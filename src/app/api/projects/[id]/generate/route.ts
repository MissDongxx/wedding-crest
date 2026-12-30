import { z } from 'zod';

import { AIMediaType, AITaskStatus } from '@/extensions/ai';
import { getUuid } from '@/shared/lib/hash';
import { respData, respErr } from '@/shared/lib/resp';
import { createAITask } from '@/shared/models/ai_task';
import {
  canAccessWeddingProject,
  getActiveWeddingPromptTemplate,
  getWeddingGeneration,
  getWeddingGenerationAllowance,
  getWeddingProject,
  reserveWeddingGenerationBatch,
  settleFailedWeddingReservation,
  updateWeddingGeneration,
  updateWeddingProject,
  upsertWeddingPromptTemplate,
} from '@/shared/models/wedding';
import {
  getWeddingActor,
  getWeddingProjectOwner,
} from '@/shared/models/wedding-actor';
import { notifyWeddingGenerationFailure } from '@/shared/services/wedding-monitor';
import { getAIService } from '@/shared/services/ai';
import {
  WEDDING_MAX_CANDIDATES,
  WEDDING_PACK_PRODUCT_ID,
} from '@/shared/wedding/config';
import {
  compileAssistantEditPrompt,
  editPlanSchema,
} from '@/shared/wedding/edit-plan';
import { getWeddingInitialGenerationIds } from '@/shared/wedding/generation-request';
import {
  compileWeddingDesignEditPrompt,
  compileWeddingPrompt,
  compileWeddingTextEditPrompt,
  getWeddingReferenceImages,
  getWeddingVersions,
} from '@/shared/wedding/prompt-compiler';
import type { WeddingProjectInput } from '@/shared/wedding/types';

const editKindSchema = z.enum([
  'assistant',
  'design',
  'lettering',
  'reduce_colors',
  'make_simpler',
  'remove_personal_element',
]);

const inputSchema = z.object({
  provider: z.string().trim().optional(),
  model: z.string().trim().min(1).optional(),
  /**
   * Small-modification flow: keep the existing illustration and re-render
   * one aspect of it (the lettering, a smaller palette, a simpler
   * composition, or fewer personal elements). The source image is passed
   * to a multimodal model as a reference.
   */
  edit: z
    .object({
      sourceGenerationId: z.string().trim().min(1),
      kind: editKindSchema,
      replaceLetteringStyle: z.boolean().optional().default(false),
      plan: editPlanSchema.optional(),
    })
    .optional(),
});

/**
 * Per-edit-kind instructions. Wrapped with the standard "keep everything
 * else identical" framing in buildQuickEditPrompt below.
 */
const QUICK_EDIT_INSTRUCTIONS: Record<
  z.infer<typeof editKindSchema>,
  (input: { personalElements: string[]; complexity: string }) => string
> = {
  assistant: () => '',
  design: () => '',
  lettering: () => '',
  reduce_colors: () =>
    'Reduce the color palette of the illustration to its two most dominant tones - quiet everything else down to a calmer two-color scheme. Keep the same composition, motifs, border and lettering exactly as in the reference image.',
  make_simpler: () =>
    'Simplify the illustration - fewer ornamental elements, more negative space, cleaner lines. Keep the same composition, framing, motifs and lettering as in the reference image, just rendered in a more pared-back version.',
  remove_personal_element: ({ personalElements }) => {
    const last = personalElements[personalElements.length - 1];
    const subject = last
      ? `the ${last}`
      : 'one of the most prominent personal motifs';
    return `Remove ${subject} from the illustration. Keep the rest of the composition, framing, border, palette, other motifs and lettering exactly as in the reference image.`;
  },
};

function buildQuickEditPrompt(
  kind: z.infer<typeof editKindSchema>,
  input: { personalElements: string[]; complexity: string }
) {
  const instruction = QUICK_EDIT_INSTRUCTIONS[kind](input);
  return [
    'Edit the wedding crest shown in the reference image.',
    'Keep the entire illustration - composition, framing, border, ornaments, palette, motifs, and ALL lettering - exactly as it appears in the reference image, except for the change below.',
    'Keep the background solid pure white (#FFFFFF) exactly as in the reference image - no transparency, alpha channel, checkerboard, grid, paper texture, backdrop, fill color, shadows or gradients.',
    `Change: ${instruction}`,
    'Do not change anything else in the design.',
  ].join('\n');
}

/**
 * Resolve the model for this generation.
 *
 * Priority: request body override → env override → provider's own configured
 * model (e.g. `runware_model` in the admin config) → hardcoded fallback.
 * We deliberately do NOT hardcode a Runware AIR id that would override a
 * freshly-saved provider model - a stale hardcoded default would produce
 * invalid-model 400s. The fallback only applies when the admin setting is
 * empty.
 *
 * That fallback is `google:nano-banana@2-lite` on Runware: the studio runs ONE
 * model across both the text-to-image and the reference-image (multimodal)
 * path, so an empty admin setting must not silently drop back to a text-only
 * AIR id like flux-schnell and break the reference-image branch. Verified
 * against Runware on 2026-09-18: nano-banana accepts width/height as long as
 * no `inputs.referenceImages` are sent.
 */
function pickModel(
  providerName: string,
  requested: string | undefined,
  providerDefault: string | undefined
) {
  return (
    requested ||
    process.env.WEDDING_AI_MODEL ||
    providerDefault ||
    (providerName === 'runware' ? 'google:nano-banana@2-lite' : 'flux-schnell')
  );
}

function isSvgReferenceImage(url: string) {
  if (/^data:image\/svg\+xml(?:;|,)/i.test(url)) return true;

  try {
    return /\.svgz?$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function assertRasterReferenceImages(urls: string[]) {
  const svgReference = urls.find(isSvgReferenceImage);
  if (!svgReference) return;

  throw new Error(
    'SVG reference images are not supported by Runware. Upload the frame as PNG, JPEG, or WebP.'
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // Pre-declared so the catch below can read a model label even when an
  // earlier step throws before the multimodal switch has been computed.
  let effectiveModel = 'google:nano-banana@2-lite';
  let projectId: string | undefined;
  let projectMarkedGenerating = false;
  let reservationIds: string[] = [];
  let alertStage:
    | Parameters<typeof notifyWeddingGenerationFailure>[0]['stage']
    | undefined;
  let alertProvider: string | undefined;
  let generationId: string | undefined;
  let providerAttempted = false;
  const submittedCandidateIds: string[] = [];
  try {
    const { id } = await params;
    projectId = id;
    const actor = await getWeddingActor();
    const user = actor.user; // Real session only: guests never create ai_task user rows.
    const guestId = request.headers.get('x-wedding-guest-id') || undefined;
    const project = await getWeddingProject(id);
    if (!project) return respErr('project not found', 404);
    const ownerId = getWeddingProjectOwner(actor, project);
    if (!(await canAccessWeddingProject({ id, userId: ownerId, guestId })))
      return respErr('project not found', 404);

    const body = inputSchema.parse(await request.json().catch(() => ({})));
    const initialRequestKey = !body.edit
      ? request.headers.get('x-wedding-generation-id')
      : null;
    if (initialRequestKey && !/^[0-9a-f-]{36}$/i.test(initialRequestKey))
      return respErr('invalid generation request id', 400);
    const initialCandidateIds = initialRequestKey
      ? await getWeddingInitialGenerationIds(
          id,
          initialRequestKey,
          WEDDING_MAX_CANDIDATES
        )
      : undefined;
    if (initialCandidateIds) {
      const existing = await Promise.all(
        initialCandidateIds.map(getWeddingGeneration)
      );
      if (existing.every(Boolean))
        return respData({
          jobId: id,
          projectId: id,
          candidates: initialCandidateIds,
          status: existing.every((row) => row?.status === 'failed')
            ? 'failed'
            : 'generating',
          productForUnlock: WEDDING_PACK_PRODUCT_ID,
          resumed: true,
        });
    }

    const allowance = await getWeddingGenerationAllowance(ownerId, id);
    if (
      !allowance.allowed &&
      !(initialCandidateIds && allowance.reasonCode === 'daily_limit')
    )
      return respErr(
        allowance.reason ?? 'generation unavailable',
        allowance.reasonCode === 'daily_limit' ? 429 : 402,
        { reasonCode: allowance.reasonCode }
      );

    // Bypass the 1-minute in-memory cache so a freshly-saved admin key
    // is picked up immediately on the next Generate click.
    alertStage = '配置';
    const { invalidateConfigsCache } = await import('@/shared/models/config');
    invalidateConfigsCache();
    const aiService = await getAIService();
    const provider = body.provider
      ? aiService.getProvider(body.provider)
      : aiService.getDefaultProvider();
    if (!provider) {
      const configured = aiService.getProviderNames();
      if (!configured.length) notifyWeddingGenerationFailure({
        stage: '配置', paid:true, projectId:id, error:{code:'providerNotConfigured'}
      });
      return respErr(
        configured.length === 0
          ? 'no AI image provider configured yet. Ask the studio admin to set a Runware API key in admin → settings.'
          : `requested provider "${body.provider}" is not configured (available: ${configured.join(', ')})`
      );
    }

    alertProvider=provider.name;
    alertStage='准备';
    const model = pickModel(
      provider.name,
      body.model,
      (provider as { configs?: { model?: string } }).configs?.model
    );

    // Resolve the edit (small modification) flow vs. the full generation
    // flow. Edit prompts are transient and intentionally not persisted to
    // the per-style template registry.
    let prompt: string;
    let referenceImages: string[] = [];
    let sourceInput: WeddingProjectInput | null = null;
    const projectUpdate: Record<string, unknown> = {};
    if (body.edit) {
      const source = await getWeddingGeneration(body.edit.sourceGenerationId);
      if (!source || source.projectId !== id) {
        return respErr('source generation not found');
      }
      if (!source.sourceImageUrl) {
        return respErr('source generation has no image yet');
      }
      referenceImages = [source.sourceImageUrl];

      // Apply quick-edit setting mutations BEFORE compiling the prompt.
      // The persisted project state stays in sync with what the prompt
      // asked the model to do.
      sourceInput = { ...project.input };
      if (body.edit.kind === 'reduce_colors') {
        const nextPalette = sourceInput.palette.slice(0, 2);
        projectUpdate.palette = JSON.stringify(nextPalette);
        sourceInput.palette = nextPalette;
      } else if (body.edit.kind === 'make_simpler') {
        projectUpdate.complexity = 'minimal';
        sourceInput.complexity = 'minimal';
      } else if (body.edit.kind === 'remove_personal_element') {
        const nextElements = sourceInput.personalElements.slice(0, -1);
        projectUpdate.personalElements = JSON.stringify(nextElements);
        sourceInput.personalElements = nextElements;
      }

      if (body.edit.kind === 'assistant') {
        if (!body.edit.plan)
          return respErr('confirmed edit plan required', 400);
        prompt = compileAssistantEditPrompt(body.edit.plan);
      } else if (body.edit.kind === 'lettering') {
        prompt = compileWeddingTextEditPrompt(sourceInput, {
          replaceLetteringStyle: body.edit.replaceLetteringStyle,
        });
      } else if (body.edit.kind === 'design') {
        prompt = compileWeddingDesignEditPrompt(sourceInput, {
          replaceLetteringStyle: body.edit.replaceLetteringStyle,
        });
      } else {
        prompt = buildQuickEditPrompt(body.edit.kind, {
          personalElements: sourceInput.personalElements,
          complexity: sourceInput.complexity,
        });
      }
    } else {
      const versions = getWeddingVersions();
      prompt = compileWeddingPrompt({
        ...project.input,
        styleVersion: versions.styleVersion,
        promptVersion: versions.promptVersion,
      });

      // Versioned prompt template persistence (spec: prompt versioning).
      const activeTemplate = await getActiveWeddingPromptTemplate(
        project.style
      );
      if (!activeTemplate || activeTemplate.template !== prompt) {
        await upsertWeddingPromptTemplate({
          id: getUuid(),
          name: `${project.style}-${versions.promptVersion}`,
          version: versions.promptVersion,
          style: project.style,
          template: prompt,
          active: true,
        });
      }
    }

    // When the user attached reference photos (personal elements) we need a
    // multimodal model - a text-only AIR id cannot consume reference images.
    // Auto-switch to a reference-image-capable model (default
    // google:nano-banana@2-lite on Runware, which accepts
    // `inputs.referenceImages`). With the current defaults this resolves to
    // the same AIR id as the text-to-image path (that is intentional: the
    // studio runs one model everywhere), so what the switch really controls
    // is the override slot - WEDDING_AI_MULTIMODAL_MODEL - plus the request
    // shape below (referenceImages instead of width/height). The id stays
    // overridable because Runware AIR ids have changed across nano-banana
    // revisions and not every account has every version enabled.
    //
    // Admin-set model / WEDDING_AI_MODEL / explicit body.model can still
    // override this by passing body.model themselves.
    //
    // Edit generations always carry a reference image (the current crest),
    // so the multimodal switch is also what makes the small-modification
    // flow work. Example reference images are skipped during edits - the
    // goal is to keep the existing design, not match a different example.
    const allReferenceImages = getWeddingReferenceImages(
      sourceInput ?? project.input,
      body.edit
        ? { kind: body.edit.kind, sourceImageUrl: referenceImages[0] }
        : undefined
    );
    // Runware's multimodal inputs accept raster images. Legacy admin frame
    // records may still point at SVG artwork even though the upload endpoint
    // now allows raster formats only. Reject those records before submitting
    // (and before changing project state) instead of surfacing Runware's opaque
    // "User generation failed" response.
    alertStage=undefined;
    assertRasterReferenceImages(allReferenceImages);
    alertStage='准备';
    const multimodalModel =
      process.env.WEDDING_AI_MULTIMODAL_MODEL || 'google:nano-banana@2-lite';
    effectiveModel = body.model
      ? model
      : allReferenceImages.length > 0
        ? multimodalModel
        : model;

    const versions = getWeddingVersions();
    reservationIds =
      !body.edit && initialCandidateIds
        ? initialCandidateIds
        : Array.from({ length: WEDDING_MAX_CANDIDATES }, () => getUuid());
    const reservation = await reserveWeddingGenerationBatch({
      projectId: id,
      userId: ownerId,
      guestId,
      candidates: reservationIds.map((candidateId, candidateIndex) => ({
        id: candidateId,
        projectId: id,
        candidateIndex,
        provider: provider.name,
        model: effectiveModel,
        prompt,
        promptVersion: versions.promptVersion,
        styleVersion: versions.styleVersion,
        layoutVersion: versions.layoutVersion,
        status: 'reserved',
        cost: 0,
      })),
    });
    if (!reservation.allowed) {
      reservationIds = [];
      return respErr(
        reservation.reason ?? 'generation limit reached',
        reservation.reasonCode === 'daily_limit' ? 429 : 402,
        { reasonCode: reservation.reasonCode }
      );
    }
    if ('existing' in reservation && reservation.existing) {
      return respData({
        jobId: id,
        projectId: id,
        candidates: reservationIds,
        status: 'generating',
        productForUnlock: WEDDING_PACK_PRODUCT_ID,
        resumed: true,
      });
    }
    projectMarkedGenerating = true;
    if (Object.keys(projectUpdate).length > 0) {
      await updateWeddingProject(id, projectUpdate as any);
    }

    // Output dimensions. Default 1024 keeps the request within every
    // Runware model's hard size cap. Bump to 2048 only when the operator
    // explicitly sets WEDDING_AI_WIDTH / WEDDING_AI_HEIGHT - some
    // Runware AIR ids cap at 1024 or 1536 and 2048 will produce a 5xx
    // that's hard to interpret from the client side. The multimodal
    // (nano-banana) path below deliberately omits width/height, so the
    // actual output size there is set by the multimodal model itself.
    const outputWidth = Number(process.env.WEDDING_AI_WIDTH) || 1024;
    const outputHeight = Number(process.env.WEDDING_AI_HEIGHT) || 1024;

    const created = [];
    for (
      let candidateIndex = 0;
      candidateIndex < WEDDING_MAX_CANDIDATES;
      candidateIndex += 1
    ) {
      // Build per-candidate options. Runware's nano-banana forbids passing
      // width/height alongside inputs.referenceImages ("either provide
      // referenceImages or specify width/height", not both), so the shape
      // of this object depends on whether the project carries reference
      // photos.
      const baseOptions: Record<string, unknown> = { candidateIndex };
      if (allReferenceImages.length === 0) {
        baseOptions.width = outputWidth;
        baseOptions.height = outputHeight;
      } else {
        baseOptions.referenceImages = allReferenceImages;
      }

      // Record the attempt before crossing the provider boundary: a timeout
      // can still have incurred provider cost, so retries must not erase it.
      await updateWeddingGeneration(reservationIds[candidateIndex], {
        status: 'generating',
        cost: -1,
      });
      providerAttempted = true;
      generationId=reservationIds[candidateIndex];
      alertStage='提交';
      const result = await provider.generate({
        params: {
          mediaType: AIMediaType.IMAGE,
          model: effectiveModel,
          prompt,
          async: true,
          options: baseOptions,
        },
      });
      if (
        result?.taskStatus === AITaskStatus.FAILED ||
        result?.taskStatus === AITaskStatus.CANCELED
      ) {
        throw Object.assign(
          new Error('Image provider returned a failed task'),
          {
            code: result.taskInfo?.errorCode || result.taskStatus,
            errorMessage: result.taskInfo?.errorMessage,
          }
        );
      }
      if (!result?.taskId)
        throw new Error(
          `AI provider did not return a task id for candidate ${candidateIndex + 1}`
        );

      alertStage='保存回执';
      // Persist the provider receipt before optional ai_task bookkeeping.
      // A bookkeeping failure must not erase an already submitted task.
      await updateWeddingGeneration(reservationIds[candidateIndex], {
        providerTaskId: result.taskId,
        sourceImageUrl: result.taskInfo?.images?.[0]?.imageUrl ?? null,
      });
      submittedCandidateIds.push(reservationIds[candidateIndex]);

      // ai_task rows require a FK'd user; guests are tracked in
      // wedding_generation only.
      const aiTask = user
        ? await createAITask({
            id: getUuid(),
            userId: user.id,
            mediaType: AIMediaType.IMAGE,
            provider: provider.name,
            model: effectiveModel,
            prompt,
            options: JSON.stringify({
              projectId: id,
              candidateIndex,
              edit: body.edit ?? null,
            }),
            status: result.taskStatus || AITaskStatus.PENDING,
            taskId: result.taskId,
            taskInfo: result.taskInfo ? JSON.stringify(result.taskInfo) : null,
            taskResult: result.taskResult
              ? JSON.stringify(result.taskResult)
              : null,
            costCredits: 0,
            scene:
              allReferenceImages.length > 0
                ? 'image-to-image'
                : 'text-to-image',
          })
        : null;
      created.push(
        await updateWeddingGeneration(reservationIds[candidateIndex], {
          aiTaskId: aiTask?.id ?? null,
          candidateIndex,
          provider: provider.name,
          model: effectiveModel,
          promptVersion: getWeddingVersions().promptVersion,
          styleVersion: getWeddingVersions().styleVersion,
          layoutVersion: getWeddingVersions().layoutVersion,
          prompt,
          status: 'generating',
          providerTaskId: result.taskId,
          sourceImageUrl: result.taskInfo?.images?.[0]?.imageUrl ?? null,
          cost: 0,
        })
      );
    }

    return respData({
      jobId: id,
      projectId: id,
      candidates: created.map((candidate) => candidate.id),
      status: 'generating',
      productForUnlock: WEDDING_PACK_PRODUCT_ID,
    });
  } catch (error) {
    if (projectId && projectMarkedGenerating) {
      try {
        await settleFailedWeddingReservation(reservationIds, providerAttempted);
      } catch (statusError) {
        console.error(
          '[wedding] failed to roll project status back after generation error',
          statusError
        );
      }
    }
    if (projectId && projectMarkedGenerating) {
      const hasSubmittedCandidates = submittedCandidateIds.length > 0;
      try {
        await updateWeddingProject(
          projectId,
          hasSubmittedCandidates ? 'generating' : 'failed'
        );
      } catch (statusError) {
        console.error(
          '[wedding] failed to reconcile project generation status',
          statusError
        );
      }
      // A submitted receipt is already durable and polling can finish it.
      // Do not turn optional bookkeeping or a later candidate failure into
      // an error that makes the frontend abandon the accepted provider task.
      if (hasSubmittedCandidates) {
        return respData({
          jobId: projectId,
          projectId,
          candidates: submittedCandidateIds,
          status: 'generating',
          productForUnlock: WEDDING_PACK_PRODUCT_ID,
        });
      }
    }
    if (alertStage && projectId) {
      await notifyWeddingGenerationFailure({
        stage: alertStage,
        paid: true, // Passed the purchase and entitlement gate above.
        projectId,
        generationId,
        provider: alertProvider,
        model: alertStage === '配置' ? undefined : effectiveModel,
        error,
      });
    }
    const modelLabel = ` model: ${effectiveModel}`;
    const base =
      error instanceof Error && error.message
        ? error.message
        : 'generation failed';
    return respErr(base.includes('model:') ? base : `${base}${modelLabel}`);
  }
}
