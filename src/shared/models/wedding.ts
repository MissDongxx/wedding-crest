/**
 * Wedding Crest Studio persistence layer.
 *
 * Reuses the template's Drizzle multi-dialect core (`@/core/db`) and the
 * Better Auth `user` / `order` tables. Wedding domain rows stay isolated in
 * the `wedding_*` table family.
 */

import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  runInDbTransaction,
  withDb,
  withDbRetry,
  type DbExecutor,
} from '@/core/db/transaction';
import { envConfigs } from '@/config';
import {
  order,
  weddingAsset,
  weddingExample,
  weddingFrame,
  weddingGeneration,
  weddingGenerationReview,
  weddingProject,
  weddingProjectElement,
  weddingPromptTemplate,
} from '@/config/db/schema';
import { getUuid } from '@/shared/lib/hash';
import { OrderStatus } from '@/shared/models/order';
import {
  countsTowardDailyImages,
  weddingAccess,
  weddingGenerationAllowance,
} from '@/shared/wedding/access';
import { WEDDING_PACK_PRODUCT_ID } from '@/shared/wedding/config';
import {
  weddingPalettes,
  WeddingProjectInput,
  type WeddingMatchExampleFlags,
} from '@/shared/wedding/types';

export type WeddingProjectRow = typeof weddingProject.$inferSelect;
export type WeddingGeneration = typeof weddingGeneration.$inferSelect;
export type WeddingGenerationReviewRow =
  | typeof weddingGenerationReview.$inferSelect
  | undefined;

export type WeddingProject = WeddingProjectRow & {
  /** Normalized input derived from the row plus its elements. */
  input: WeddingProjectInput;
  generations: WeddingGeneration[];
  elements: (typeof weddingProjectElement.$inferSelect)[];
};

export type NewWeddingGeneration = typeof weddingGeneration.$inferInsert;
export type NewWeddingAsset = typeof weddingAsset.$inferInsert;

/* -------------------------------------------------------------------------- */
/* Input normalization                                                         */
/* -------------------------------------------------------------------------- */

function parseInitials(value: string): string[] {
  return value
    .split('')
    .map((letter) => letter.trim().charAt(0).toUpperCase())
    .filter(Boolean);
}

function parsePalette(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed))
      return parsed.filter((c) => typeof c === 'string');
  } catch {
    // fall through to default palette
  }
  return weddingPalettes[0].colors;
}

function buildInput(
  row: WeddingProjectRow,
  elements: (typeof weddingProjectElement.$inferSelect)[]
): WeddingProjectInput {
  const flowers = elements
    .filter((element) => element.type === 'flower')
    .map((element) => element.value);
  const personalElements = elements
    .filter((element) => element.type === 'personal')
    .map((element) => element.value);
  const personalImages = elements
    .filter((element) => element.type === 'personal_image')
    .map((element) => element.value)
    .filter((url) => /^https?:\/\//.test(url) || url.startsWith('/'));
  const frameElements = elements.filter((element) => element.type === 'frame');
  const frameId = frameElements.length > 0 ? frameElements[0].value : null;

  // "Same as example" plumbing. The example image URL and the per-property
  // match flags are stored as two element rows (type='example_image' and
  // type='example_match') so we don't have to migrate the wedding_project
  // schema. The flags JSON is parsed defensively — an invalid/legacy row
  // silently falls back to "no match flags" rather than breaking the
  // prompt compiler.
  const exampleImageElement = elements.find(
    (element) => element.type === 'example_image'
  );
  const exampleStyleElement = elements.find(
    (element) => element.type === 'example_style'
  );
  const exampleMatchElement = elements.find(
    (element) => element.type === 'example_match'
  );
  const exampleImage = exampleImageElement?.value ?? null;
  const exampleStyle = exampleStyleElement?.value ?? null;
  let matchExample: WeddingProjectInput['matchExample'] = null;
  if (exampleMatchElement?.value) {
    try {
      const parsed = JSON.parse(exampleMatchElement.value);
      if (parsed && typeof parsed === 'object') {
        matchExample = {
          border: Boolean(parsed.border),
          palette: Boolean(parsed.palette),
          flowers: Boolean(parsed.flowers),
          elements: Boolean(parsed.elements),
        };
      }
    } catch {
      matchExample = null;
    }
  }

  return {
    partner1: row.partner1,
    partner2: row.partner2,
    initials: parseInitials(row.initials),
    weddingDate: row.weddingDate,
    style: row.style,
    layout: row.layout,
    typography: row.typography,
    palette: parsePalette(row.palette),
    location: row.location,
    venue: row.venue,
    flowers,
    personalElements,
    personalImages: personalImages.length > 0 ? personalImages : undefined,
    complexity: row.complexity,
    nameDisplay: (row as WeddingProjectRow & { nameDisplay?: string })
      .nameDisplay
      ? ((row as WeddingProjectRow & { nameDisplay?: string })
          .nameDisplay as WeddingProjectInput['nameDisplay'])
      : 'initials_amp',
    showDate:
      (row as WeddingProjectRow & { showDate?: boolean }).showDate !== false,
    showLocation: elements.some(
      (element) => element.type === 'show_location' && element.value === 'true'
    ),
    frameId,
    exampleImage,
    exampleStyle,
    matchExample,
  };
}

function getProjectElements(exec: DbExecutor, projectId: string) {
  return exec
    .select()
    .from(weddingProjectElement)
    .where(eq(weddingProjectElement.projectId, projectId))
    .orderBy(asc(weddingProjectElement.createdAt));
}

/* -------------------------------------------------------------------------- */
/* Projects                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Read a project plus its elements and generations through `exec`.
 *
 * Kept separate from `getWeddingProject` so a create can read its own result
 * back on the transaction's connection instead of opening new ones (which is
 * exactly where the old create flow used to fail *after* committing).
 */
async function loadWeddingProject(
  exec: DbExecutor,
  id: string
): Promise<WeddingProject | null> {
  const [row] = await exec
    .select()
    .from(weddingProject)
    .where(eq(weddingProject.id, id));
  if (!row) return null;

  const [elements, generations] = await Promise.all([
    getProjectElements(exec, id),
    exec
      .select()
      .from(weddingGeneration)
      .where(eq(weddingGeneration.projectId, id))
      .orderBy(
        asc(weddingGeneration.candidateIndex),
        asc(weddingGeneration.createdAt)
      ),
  ]);

  const input = buildInput(row, elements);
  // Read the frame on the same connection: opening a second one here used to
  // double the failure surface of every project read.
  const frame = input.frameId
    ? await getWeddingFrame(input.frameId, exec)
    : null;
  return {
    ...row,
    elements,
    generations,
    input: {
      ...input,
      frameUrl: frame?.url ?? null,
    },
  };
}

export async function getWeddingProject(
  id: string
): Promise<WeddingProject | null> {
  // Wrapped so a dropped Hyperdrive connection is retried instead of failing
  // the request — this read sits in front of generation, so a transient blip
  // used to cost the user an entire generation attempt.
  return withDb((exec) => loadWeddingProject(exec, id), {
    label: 'getWeddingProject',
  });
}

export async function listWeddingProjectsForUser(userId: string) {
  return db()
    .select()
    .from(weddingProject)
    .where(eq(weddingProject.userId, userId))
    .orderBy(desc(weddingProject.updatedAt));
}

export async function listWeddingProjectsForGuest(guestId: string) {
  return db()
    .select()
    .from(weddingProject)
    .where(
      and(eq(weddingProject.guestId, guestId), isNull(weddingProject.userId))
    )
    .orderBy(desc(weddingProject.updatedAt));
}

export interface CreateWeddingProjectParams {
  id?: string;
  userId?: string;
  guestId?: string;
  partner1: string;
  partner2: string;
  initials?: string[];
  weddingDate?: string | null;
  location?: string | null;
  venue?: string | null;
  style: string;
  layout: string;
  typography?: string;
  palette: string[];
  complexity?: string;
  nameDisplay?: string;
  showDate?: boolean;
  showLocation?: boolean;
  flowers?: string[];
  personalElements?: string[];
  personalImages?: string[];
  frameId?: string | null;
  /** Reference image URL from the `wedding_example` the user came in with.
   *  Stored as an `example_image` element and forwarded to the multimodal
   *  model as the first reference image so flagged properties can match. */
  exampleImage?: string | null;
  /** The example reference's own style id, captured so the prompt compiler
   *  can tell whether the user kept the example's style or switched. Stored
   *  as an `example_style` element row alongside `example_image`. */
  exampleStyle?: string | null;
  /** Per-property "match the example image" flags. Stored as a single
   *  `example_match` element (JSON-encoded) so we don't need a schema
   *  migration. */
  matchExample?: WeddingMatchExampleFlags | null;
  status?: string;
}

export async function createWeddingProject(params: CreateWeddingProjectParams) {
  const id = params.id ?? getUuid();
  const initials =
    params.initials && params.initials.length > 0
      ? params.initials
          .map((letter) => letter.trim().charAt(0).toUpperCase())
          .filter(Boolean)
      : [
          params.partner1.trim().charAt(0).toUpperCase(),
          params.partner2.trim().charAt(0).toUpperCase(),
        ];

  const projectValues = {
    id,
    userId: params.userId ?? null,
    guestId: params.guestId ?? null,
    partner1: params.partner1.trim(),
    partner2: params.partner2.trim(),
    initials: initials.join(''),
    weddingDate: params.weddingDate ?? null,
    location: params.location ?? null,
    venue: params.venue ?? null,
    style: params.style,
    layout: params.layout,
    typography: params.typography ?? 'editorial_rose',
    palette: JSON.stringify(params.palette ?? weddingPalettes[0].colors),
    complexity: params.complexity ?? 'medium',
    nameDisplay: params.nameDisplay ?? 'initials_amp',
    showDate: params.showDate !== false,
    status: params.status ?? 'draft',
  };

  const elements = [
    ...(params.showLocation === true
      ? [{ id: getUuid(), projectId: id, type: 'show_location', value: 'true' }]
      : []),
    ...(params.flowers ?? []).map((value) => ({
      id: getUuid(),
      projectId: id,
      type: 'flower',
      value,
    })),
    ...(params.personalElements ?? []).map((value) => ({
      id: getUuid(),
      projectId: id,
      type: 'personal',
      value,
    })),
    ...(params.personalImages ?? [])
      .filter((url) => /^https?:\/\//.test(url) || url.startsWith('/'))
      .map((value) => ({
        id: getUuid(),
        projectId: id,
        type: 'personal_image',
        value,
      })),
    ...(params.frameId
      ? [
          {
            id: getUuid(),
            projectId: id,
            type: 'frame',
            value: params.frameId,
          },
        ]
      : []),
    // The example reference image + per-property "match the example"
    // flags are stored as two element rows. We only persist them when
    // exampleImage is a usable URL — matchExample without a reference
    // image is a no-op in the prompt compiler.
    ...(params.exampleImage && /^https?:\/\//.test(params.exampleImage)
      ? [
          {
            id: getUuid(),
            projectId: id,
            type: 'example_image',
            value: params.exampleImage,
          },
        ]
      : []),
    ...(params.exampleImage &&
    /^https?:\/\//.test(params.exampleImage) &&
    params.matchExample
      ? [
          {
            id: getUuid(),
            projectId: id,
            type: 'example_match',
            value: JSON.stringify(params.matchExample),
          },
        ]
      : []),
    // The example's own style id. Persisted only when both an example
    // image and a style are present - the prompt compiler treats a stray
    // exampleStyle as "no reference" and ignores it.
    ...(params.exampleImage &&
    /^https?:\/\//.test(params.exampleImage) &&
    params.exampleStyle
      ? [
          {
            id: getUuid(),
            projectId: id,
            type: 'example_style',
            value: params.exampleStyle,
          },
        ]
      : []),
  ];

  // Project + its element rows are written in ONE transaction on ONE
  // connection. Previously each statement called `db()` separately, which on
  // Cloudflare/Hyperdrive means a separate TCP connection — if the second
  // one failed the project stayed committed with zero element rows (flowers,
  // frame and the example wiring silently lost). A transaction makes the
  // write all-or-nothing, and the read-back below reuses the same
  // connection so a commit is never reported as a failure.
  //
  // Both writes are idempotent for a fixed `id`, so the transient-error
  // retry can never create duplicate rows: the project insert skips an
  // already-written row and the elements are replaced, not appended.
  return runInDbTransaction(
    async (tx) => {
      if (!params.userId)
        throw new Error(
          'Purchase your image pack to continue your wedding design.'
        );
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`wedding:user:${params.userId}`}, 0))`
      );
      const access = await readWeddingAccess(tx, params.userId);
      const [existing] = await tx
        .select({ id: weddingProject.id, userId: weddingProject.userId })
        .from(weddingProject)
        .where(eq(weddingProject.id, id));
      if (existing && existing.userId !== params.userId)
        throw new Error('project not found');
      if (existing) return loadWeddingProject(tx, id);
      if (!access.canCreateProject) {
        throw new Error(
          'Purchase your image pack to start a new design. Your choices are saved.'
        );
      }
      await tx
        .insert(weddingProject)
        .values(projectValues)
        .onConflictDoNothing();

      if (elements.length > 0) {
        await tx
          .delete(weddingProjectElement)
          .where(eq(weddingProjectElement.projectId, id));
        await tx.insert(weddingProjectElement).values(elements);
      }

      // Prepaid checkout precedes project creation. Link one paid receipt to its first
      // owned draft for funnel attribution only; entitlement remains owner-wide.
      const [unlinkedPurchase] = await tx
        .select({ id: order.id })
        .from(order)
        .where(
          and(
            eq(order.userId, params.userId),
            eq(order.productId, WEDDING_PACK_PRODUCT_ID),
            eq(order.status, OrderStatus.PAID),
            isNull(order.projectId)
          )
        )
        .orderBy(asc(order.createdAt))
        .limit(1);
      if (unlinkedPurchase) {
        await tx
          .update(order)
          .set({ projectId: id })
          .where(
            and(
              eq(order.id, unlinkedPurchase.id),
              eq(order.userId, params.userId),
              eq(order.status, OrderStatus.PAID),
              isNull(order.projectId)
            )
          );
      }

      const created = await loadWeddingProject(tx, id);
      if (!created) {
        throw new Error(`wedding project ${id} disappeared after insert`);
      }
      return created;
    },
    { retry: true, label: 'createWeddingProject' }
  );
}

/** Update project status (string shorthand) or config fields. */
export async function updateWeddingProject(
  id: string,
  update: string | Partial<typeof weddingProject.$inferInsert>
) {
  const values =
    typeof update === 'string' ? { status: update } : (update as any);
  await db()
    .update(weddingProject)
    .set(values)
    .where(eq(weddingProject.id, id));
  return getWeddingProject(id);
}

/** Element types whose rows can be replaced wholesale by the edit flow. */
export type WeddingElementPatch = {
  showLocation?: boolean;
  flowers?: string[];
  personalElements?: string[];
  personalImages?: string[];
  frameId?: string | null;
};

/**
 * Replace the element rows for any field present in the patch. Each
 * provided field deletes its existing rows of that type and inserts the
 * new values, so the project's flowers / personal elements / reference
 * photos / frame always mirror exactly what the edit flow sent. Fields
 * absent from the patch keep their current rows untouched, so the
 * caller can update a single field without touching the others.
 */
export async function updateWeddingProjectElements(
  id: string,
  patch: WeddingElementPatch
) {
  const byType: { type: string; values: string[] }[] = [];
  if (patch.showLocation !== undefined)
    byType.push({
      type: 'show_location',
      values: patch.showLocation ? ['true'] : [],
    });
  if (patch.flowers) byType.push({ type: 'flower', values: patch.flowers });
  if (patch.personalElements)
    byType.push({ type: 'personal', values: patch.personalElements });
  if (patch.personalImages)
    byType.push({
      type: 'personal_image',
      values: patch.personalImages.filter(
        (url) => /^https?:\/\//.test(url) || url.startsWith('/')
      ),
    });
  if (patch.frameId !== undefined)
    byType.push({
      type: 'frame',
      values: patch.frameId ? [patch.frameId] : [],
    });

  if (byType.length === 0) return;

  // Same reasoning as the create path: the delete/insert pairs used to run
  // on separate connections, so a failure after a delete left the project
  // missing that field entirely. One transaction keeps each field's swap
  // atomic, and the whole patch is retried once on a transient error.
  await runInDbTransaction(
    async (tx) => {
      for (const { type, values } of byType) {
        await tx
          .delete(weddingProjectElement)
          .where(
            and(
              eq(weddingProjectElement.projectId, id),
              eq(weddingProjectElement.type, type)
            )
          );
        if (values.length > 0) {
          await tx.insert(weddingProjectElement).values(
            values.map((value) => ({
              id: getUuid(),
              projectId: id,
              type,
              value,
            }))
          );
        }
      }
    },
    { retry: true, label: 'updateWeddingProjectElements' }
  );
}

export async function claimWeddingProject(id: string, userId: string) {
  // Idempotent, so a retry after a dropped connection is harmless.
  return withDbRetry(
    async () => {
      const [row] = await db()
        .update(weddingProject)
        .set({ userId })
        .where(and(eq(weddingProject.id, id), isNull(weddingProject.userId)))
        .returning();
      return row;
    },
    { label: 'claimWeddingProject' }
  );
}

export async function canAccessWeddingProject({
  id,
  userId,
  guestId,
}: {
  id: string;
  userId?: string;
  guestId?: string;
}): Promise<boolean> {
  return withDb(
    async (exec) => {
      const [row] = await exec
        .select()
        .from(weddingProject)
        .where(eq(weddingProject.id, id));
      if (!row) return false;
      if (userId && row.userId === userId) return true;
      // Guests keep access only while the project has not been claimed yet.
      if (!row.userId && guestId && row.guestId === guestId) return true;
      return false;
    },
    { label: 'canAccessWeddingProject' }
  );
}

/* -------------------------------------------------------------------------- */
/* Generations                                                                 */
/* -------------------------------------------------------------------------- */

export async function getWeddingGeneration(id: string) {
  const [row] = await db()
    .select()
    .from(weddingGeneration)
    .where(eq(weddingGeneration.id, id));
  return row ?? null;
}

/** Read paid orders, never pending/failed checkouts. Called inside the owner lock for writes. */
async function readWeddingAccess(
  exec: DbExecutor,
  userId?: string,
  projectId?: string,
  now = new Date()
) {
  if (!userId && !projectId) return weddingAccess([], 0, now);
  const projects = await exec
    .select({ id: weddingProject.id })
    .from(weddingProject)
    .where(
      userId
        ? eq(weddingProject.userId, userId)
        : eq(weddingProject.id, projectId!)
    );
  const purchases = await exec
    .select({ id: order.id, paidAt: order.paidAt, createdAt: order.createdAt })
    .from(order)
    .where(
      and(
        userId
          ? or(
              eq(order.userId, userId),
              inArray(
                order.projectId,
                projects.map((p: { id: string }) => p.id)
              )
            )
          : eq(order.projectId, projectId!),
        eq(order.productId, WEDDING_PACK_PRODUCT_ID),
        eq(order.status, OrderStatus.PAID)
      )
    );
  return weddingAccess(purchases, projects.length, now);
}

type WeddingGenerationUsage = Pick<
  WeddingGeneration,
  'id' | 'projectId' | 'status' | 'cost' | 'createdAt'
>;
async function readWeddingOwnerGenerations(
  exec: DbExecutor,
  userId?: string,
  projectId?: string
): Promise<WeddingGenerationUsage[]> {
  return exec
    .select({
      id: weddingGeneration.id,
      projectId: weddingGeneration.projectId,
      status: weddingGeneration.status,
      cost: weddingGeneration.cost,
      createdAt: weddingGeneration.createdAt,
    })
    .from(weddingGeneration)
    .innerJoin(
      weddingProject,
      eq(weddingGeneration.projectId, weddingProject.id)
    )
    .where(
      userId
        ? eq(weddingProject.userId, userId)
        : eq(weddingProject.id, projectId!)
    );
}

export async function getWeddingAccountAccess(userId: string) {
  return withDb((exec) => readWeddingAccess(exec, userId), {
    label: 'getWeddingAccountAccess',
  });
}

export async function getWeddingGenerationAllowance(
  userId?: string,
  projectId?: string
) {
  return withDb(
    async (exec) => {
      const now = new Date();
      const access = await readWeddingAccess(exec, userId, projectId, now);
      const rows = await readWeddingOwnerGenerations(exec, userId, projectId);
      return weddingGenerationAllowance(
        access,
        rows.filter((row: WeddingGenerationUsage) =>
          countsTowardDailyImages(row, now)
        ).length
      );
    },
    { label: 'getWeddingGenerationAllowance' }
  );
}

/** Persist quota before external work. Locks are transaction-scoped, never held
 * during provider calls. Reserved rows count toward both batch and owner limits.
 * Fail closed on dialects whose transaction abstraction is non-transactional.
 */
export async function reserveWeddingGenerationBatch(params: {
  projectId: string;
  userId?: string;
  guestId?: string;
  candidates: (typeof weddingGeneration.$inferInsert)[];
}) {
  if (envConfigs.database_provider !== 'postgresql') {
    throw new Error(
      'Atomic wedding generation reservation requires PostgreSQL'
    );
  }
  return runInDbTransaction(async (tx) => {
    const ownerKey = params.userId
      ? `wedding:user:${params.userId}`
      : `wedding:guest:${params.guestId ?? '__none__'}`;
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${ownerKey}, 0))`
    );
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`wedding:project:${params.projectId}`}, 0))`
    );
    const [project] = await tx
      .select()
      .from(weddingProject)
      .where(eq(weddingProject.id, params.projectId))
      .for('update');
    if (
      !project ||
      !(
        (params.userId && project.userId === params.userId) ||
        (!project.userId &&
          params.guestId &&
          project.guestId === params.guestId)
      )
    ) {
      throw new Error('project not found');
    }
    // Same initial key is a provider-at-most-once reservation even across concurrent returns.
    // Inspect inside both owner/project locks before evaluating exhausted quotas.
    const existing = await tx
      .select({ id: weddingGeneration.id })
      .from(weddingGeneration)
      .where(
        inArray(
          weddingGeneration.id,
          params.candidates.map((candidate) => candidate.id)
        )
      );
    if (existing.length > 0)
      return { allowed: true as const, existing: true as const };
    const now = new Date();
    const access = await readWeddingAccess(
      tx,
      params.userId,
      params.projectId,
      now
    );
    const rows = await readWeddingOwnerGenerations(
      tx,
      params.userId,
      params.projectId
    );
    const projectRows = rows.filter(
      (row: WeddingGenerationUsage) => row.projectId === params.projectId
    );
    const todayImages = rows.filter((row: WeddingGenerationUsage) =>
      countsTowardDailyImages(row, now)
    ).length;
    const allowance = weddingGenerationAllowance(
      access,
      todayImages + params.candidates.length - 1
    );
    if (!allowance.allowed)
      return {
        allowed: false as const,
        reason: allowance.reason,
        reasonCode: allowance.reasonCode,
      };
    // Same-project duplicate clicks must not submit overlapping batches, even
    // when the project still has regeneration quota.
    if (
      projectRows.some(
        (row: WeddingGenerationUsage) =>
          row.status === 'reserved' || row.status === 'generating'
      )
    ) {
      return {
        allowed: false as const,
        reason: 'A generation is already in progress for this project.',
      };
    }
    await tx.insert(weddingGeneration).values(
      params.candidates.map((candidate) => ({
        ...candidate,
        status: 'reserved',
      }))
    );
    await tx
      .update(weddingProject)
      .set({ status: 'generating' })
      .where(eq(weddingProject.id, params.projectId));
    return { allowed: true as const };
  });
}

/** Release only a batch with no provider attempts. After any attempt, retain
 * every slot as charged (cost=-1 is an internal quota marker, not money).
 * This protects paid/ambiguous submissions and keeps partial batches whole.
 */
export async function settleFailedWeddingReservation(
  ids: string[],
  attempted: boolean
) {
  if (!ids.length) return;
  if (!attempted) {
    await db()
      .delete(weddingGeneration)
      .where(
        and(
          inArray(weddingGeneration.id, ids),
          or(
            eq(weddingGeneration.status, 'reserved'),
            and(
              eq(weddingGeneration.status, 'generating'),
              isNull(weddingGeneration.providerTaskId)
            )
          )
        )
      );
  } else {
    await db()
      .update(weddingGeneration)
      .set({ status: 'failed', cost: -1 })
      .where(
        and(
          inArray(weddingGeneration.id, ids),
          or(
            eq(weddingGeneration.status, 'reserved'),
            and(
              eq(weddingGeneration.status, 'generating'),
              isNull(weddingGeneration.providerTaskId)
            )
          )
        )
      );
  }
}

export async function createWeddingGeneration(
  data: typeof weddingGeneration.$inferInsert
) {
  const [row] = await db().insert(weddingGeneration).values(data).returning();
  return row;
}

// Only the poll that wins this transition should notify support.
export async function markWeddingGenerationFailed(id: string, expectedStatus: string) {
  const [changed] = await db()
    .update(weddingGeneration)
    .set({ status: 'failed', cost: 0 })
    .where(
      and(
        eq(weddingGeneration.id, id),
        eq(weddingGeneration.status, expectedStatus)
      )
    )
    .returning({ id: weddingGeneration.id });
  return Boolean(changed);
}

export async function updateWeddingGeneration(
  id: string,
  update: Partial<typeof weddingGeneration.$inferInsert>
) {
  const [row] = await db()
    .update(weddingGeneration)
    .set(update)
    .where(eq(weddingGeneration.id, id))
    .returning();
  return row;
}

export async function createWeddingReview(
  data: typeof weddingGenerationReview.$inferInsert
) {
  const [row] = await db()
    .insert(weddingGenerationReview)
    .values(data)
    .returning();
  return row;
}

/**
 * Number of batches stored, including reservations and submitted failures.
 * Only failed rows with no provider submission/charge marker are refundable.
 */
export async function countWeddingGenerationBatches(
  projectId: string,
  candidatesPerBatch: number
) {
  const rows = await withDb(
    async (exec) =>
      await exec
        .select({ id: weddingGeneration.id })
        .from(weddingGeneration)
        .where(
          and(
            eq(weddingGeneration.projectId, projectId),
            or(
              ne(weddingGeneration.status, 'failed'),
              eq(weddingGeneration.cost, -1),
              sql`${weddingGeneration.providerTaskId} is not null`
            )
          )
        ),
    { label: 'countWeddingGenerationBatches' }
  );
  return Math.ceil(rows.length / candidatesPerBatch);
}

/** Projects of a user/guest that already contain generations. */
export async function countProjectsWithGenerations(params: {
  userId?: string;
  guestId?: string;
}) {
  return withDb(
    async (exec) => {
      const owners = await exec
        .select({
          id: weddingProject.id,
          userId: weddingProject.userId,
          guestId: weddingProject.guestId,
        })
        .from(weddingProject)
        .where(
          params.userId
            ? eq(weddingProject.userId, params.userId)
            : eq(weddingProject.guestId, params.guestId ?? '__none__')
        );
      if (owners.length === 0) return 0;
      const ids = owners.map((owner: { id: string }) => owner.id);
      const rows = await exec
        .selectDistinct({ projectId: weddingGeneration.projectId })
        .from(weddingGeneration)
        .where(
          and(
            inArray(weddingGeneration.projectId, ids),
            or(
              ne(weddingGeneration.status, 'failed'),
              eq(weddingGeneration.cost, -1),
              sql`${weddingGeneration.providerTaskId} is not null`
            )
          )
        );
      return rows.length;
    },
    { label: 'countProjectsWithGenerations' }
  );
}

/** Return one existing project that already contains a generation. */
export async function findWeddingProjectWithGeneration(params: {
  userId?: string;
  guestId?: string;
}) {
  return withDb(
    async (exec) => {
      const owners = await exec
        .select({ id: weddingProject.id })
        .from(weddingProject)
        .where(
          params.userId
            ? eq(weddingProject.userId, params.userId)
            : eq(weddingProject.guestId, params.guestId ?? '__none__')
        );
      if (owners.length === 0) return null;

      const [row] = await exec
        .select({ projectId: weddingGeneration.projectId })
        .from(weddingGeneration)
        .where(
          inArray(
            weddingGeneration.projectId,
            owners.map((owner: { id: string }) => owner.id)
          )
        )
        .orderBy(asc(weddingGeneration.createdAt))
        .limit(1);

      return row?.projectId ?? null;
    },
    { label: 'findWeddingProjectWithGeneration' }
  );
}

/* -------------------------------------------------------------------------- */
/* Paid entitlement                                                            */
/* -------------------------------------------------------------------------- */

export async function hasPaidWeddingOrder(
  userId: string | undefined,
  projectId?: string,
  guestId?: string
): Promise<boolean> {
  // Downloads remain available after generation access expires. Verify ownership first.
  if (
    !projectId ||
    !(await canAccessWeddingProject({ id: projectId, userId, guestId }))
  ) {
    return false;
  }
  const orders = await withDb(
    async (exec) =>
      await exec
        .select({ id: order.id })
        .from(order)
        .where(
          and(
            userId
              ? or(eq(order.userId, userId), eq(order.projectId, projectId))
              : eq(order.projectId, projectId),
            eq(order.productId, WEDDING_PACK_PRODUCT_ID),
            eq(order.status, OrderStatus.PAID)
          )
        )
        .limit(1),
    { label: 'hasPaidWeddingOrder' }
  );
  return orders.length > 0;
}

/* -------------------------------------------------------------------------- */
/* Assets & prompt templates                                                   */
/* -------------------------------------------------------------------------- */

export async function saveWeddingAssets(
  projectId: string,
  assets: (typeof weddingAsset.$inferInsert)[]
) {
  if (assets.length === 0) return;
  // Delete + insert must not be split across connections: a failure after
  // the delete would leave the project with no assets at all.
  await runInDbTransaction(
    async (tx) => {
      await tx
        .delete(weddingAsset)
        .where(and(eq(weddingAsset.projectId, projectId)));
      await tx.insert(weddingAsset).values(assets);
    },
    { retry: true }
  );
}

export async function getWeddingAssets(projectId: string) {
  return db()
    .select()
    .from(weddingAsset)
    .where(eq(weddingAsset.projectId, projectId));
}

export async function upsertWeddingPromptTemplate(
  data: typeof weddingPromptTemplate.$inferInsert
) {
  const [row] = await db()
    .insert(weddingPromptTemplate)
    .values(data)
    .returning();
  return row;
}

export async function getActiveWeddingPromptTemplate(style: string) {
  const [row] = await db()
    .select()
    .from(weddingPromptTemplate)
    .where(
      and(
        eq(weddingPromptTemplate.style, style),
        eq(weddingPromptTemplate.active, true)
      )
    )
    .orderBy(desc(weddingPromptTemplate.createdAt));
  return row ?? null;
}

/* -------------------------------------------------------------------------- */
/* Wedding Frame (admin-managed border library)                                 */
/* -------------------------------------------------------------------------- */

export type WeddingFrameRow = typeof weddingFrame.$inferSelect;
export type NewWeddingFrame = typeof weddingFrame.$inferInsert;
export type WeddingExampleRow = typeof weddingExample.$inferSelect;
export type NewWeddingExample = typeof weddingExample.$inferInsert;

export async function listWeddingFrames(opts?: {
  style?: string;
  activeOnly?: boolean;
}) {
  const filters = [];
  if (opts?.style) {
    filters.push(
      or(isNull(weddingFrame.style), eq(weddingFrame.style, opts.style))
    );
  }
  if (opts?.activeOnly) filters.push(eq(weddingFrame.isActive, true));
  return db()
    .select()
    .from(weddingFrame)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(asc(weddingFrame.sortOrder), asc(weddingFrame.createdAt));
}

export async function getWeddingFrame(id: string, exec?: DbExecutor) {
  const [row] = await (exec ?? db())
    .select()
    .from(weddingFrame)
    .where(eq(weddingFrame.id, id));
  return row ?? null;
}

export async function createWeddingFrame(data: NewWeddingFrame) {
  const [row] = await db().insert(weddingFrame).values(data).returning();
  return row;
}

export async function updateWeddingFrame(
  id: string,
  patch: Partial<Omit<NewWeddingFrame, 'id' | 'createdAt'>>
) {
  const [row] = await db()
    .update(weddingFrame)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(weddingFrame.id, id))
    .returning();
  return row ?? null;
}

export async function deleteWeddingFrame(id: string) {
  const [row] = await db()
    .delete(weddingFrame)
    .where(eq(weddingFrame.id, id))
    .returning();
  return row ?? null;
}

export async function countWeddingFrames() {
  const rows = await db().select({ id: weddingFrame.id }).from(weddingFrame);
  return rows.length;
}

/* -------------------------------------------------------------------------- */
/* Wedding Example (home-page real product photos)                              */
/* -------------------------------------------------------------------------- */

export type WeddingExampleListOptions = {
  style?: string;
  activeOnly?: boolean;
};

export async function listWeddingExamples(opts?: WeddingExampleListOptions) {
  const filters = [];
  if (opts?.style) filters.push(eq(weddingExample.style, opts.style));
  if (opts?.activeOnly) filters.push(eq(weddingExample.isActive, true));
  return db()
    .select()
    .from(weddingExample)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(asc(weddingExample.sortOrder), asc(weddingExample.createdAt));
}

/**
 * Public pages should remain renderable when the optional examples database
 * is unavailable. The timeout prevents a stalled Hyperdrive query from
 * holding the whole page response open.
 */
export async function listWeddingExamplesSafe(
  opts?: WeddingExampleListOptions,
  timeoutMs = 3000
) {
  try {
    return await Promise.race([
      listWeddingExamples(opts),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('wedding examples query timed out')),
          timeoutMs
        )
      ),
    ]);
  } catch {
    return [];
  }
}

export async function getWeddingExample(id: string) {
  const [row] = await db()
    .select()
    .from(weddingExample)
    .where(eq(weddingExample.id, id));
  return row ?? null;
}

export async function createWeddingExample(data: NewWeddingExample) {
  const [row] = await db().insert(weddingExample).values(data).returning();
  return row;
}

export async function updateWeddingExample(
  id: string,
  patch: Partial<Omit<NewWeddingExample, 'id' | 'createdAt'>>
) {
  const [row] = await db()
    .update(weddingExample)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(weddingExample.id, id))
    .returning();
  return row ?? null;
}

export async function deleteWeddingExample(id: string) {
  const [row] = await db()
    .delete(weddingExample)
    .where(eq(weddingExample.id, id))
    .returning();
  return row ?? null;
}

export async function countWeddingExamples() {
  const rows = await db()
    .select({ id: weddingExample.id })
    .from(weddingExample);
  return rows.length;
}
