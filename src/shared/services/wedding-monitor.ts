import { getCloudflareContext } from '@opennextjs/cloudflare';

type Failure = {
  stage: '配置' | '准备' | '提交' | '存储图片' | '保存回执' | '查询结果';
  projectId: string;
  generationId?: string;
  provider?: string;
  model?: string;
  error: unknown;
  paid?: boolean;
};

// Never forward raw provider bodies, prompts, signed image URLs or stack traces.
function identifier(value: unknown) {
  return typeof value === 'string' &&
    /^[\w:-][\w:@./-]{0,95}$/.test(value) &&
    !/(:\/\/|^sk-|^xkeysib-|^[^:]+@)/i.test(value)
    ? value
    : undefined;
}

function reasonFor(stage: Failure['stage'], status: number, hint: string) {
  if (
    /invalidapi(key|token)|authenticationerror|unauthorized/.test(hint) ||
    status === 401
  )
    return '服务商鉴权失败，请检查当前生效的 API 密钥是否正确、是否已失效。';
  if (
    /quota|credit|balance|billing|insufficientfund/.test(hint) ||
    status === 402
  )
    return '服务商余额或用量额度不足，请检查余额和账单上限。';
  if (/moderation|contentpolicy|safety|nsfw/.test(hint))
    return '服务商内容审核未通过。';
  if (status === 403) return '服务商拒绝访问，请检查账户和模型权限。';
  if (status === 429 || /ratelimit|toomanyrequests/.test(hint))
    return '服务商限流，请检查请求频率和并发配额。';
  if (/timeout|timedout|aborterror/.test(hint) || [408, 504].includes(status))
    return '请求超时，未及时收到服务商响应。';
  if (/fetchfailed|econn|enotfound|network/.test(hint))
    return '网络连接失败，请检查服务商连通性。';
  if (status >= 500) return '服务商返回服务器错误，请检查其服务状态。';
  if (/providernotconfigured/.test(hint)) return '未配置可用的生图服务商。';
  if (/storagenotconfigured/.test(hint))
    return '未配置 OpenAI 图片所需的 R2 或 S3 存储。';
  if (/invalidresponse/.test(hint)) return '服务商响应为空或不是有效 JSON。';
  if (/model/.test(hint))
    return '模型不可用或不支持本次请求，请检查模型 ID 和参数。';
  if (/cancel/.test(hint)) return '服务商已取消任务。';
  if (/didnotreturnataskid/.test(hint)) return '服务商未返回任务 ID。';
  if (/didnotincludeanimage/.test(hint)) return '服务商返回结果中缺少图片。';
  if (status === 400 || status === 422 || /parameter|invalidinput/.test(hint))
    return '服务商拒绝请求，请检查输入图片、尺寸和参数。';
  if (stage === '存储图片') return '生成的图片处理或上传失败，请检查对象存储。';
  if (stage === '保存回执') return '服务商已响应，但任务回执写入数据库失败。';
  return stage + '失败，请按下方时间和任务 ID 核查日志。';
}

function failureDetails(failure: Failure) {
  const { error, stage } = failure;
  const cause = (error ?? {}) as Record<string, unknown>;
  const code = identifier(cause.code) ?? identifier(cause.errorCode);
  const status =
    typeof cause.status === 'number' && /^[45]\d\d$/.test(String(cause.status))
      ? cause.status
      : 0;
  const hint = [code, cause.name, cause.message, cause.errorMessage]
    .filter((s) => typeof s === 'string')
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const reason = reasonFor(stage, status, hint);
  return { stage, status, code, reason };
}

// Never block a user response or expose the Feishu credentials to the site.
// A retry uses the same ID; Monitor claims each event atomically in D1.
function report(
  info: Omit<Failure, 'stage' | 'error'>,
  details?: ReturnType<typeof failureDetails>
) {
  const event = {
    kind: details ? 'failed' : 'success',
    at: Date.now(),
    project: identifier(info.projectId),
    generation: identifier(info.generationId),
    provider: identifier(info.provider),
    model: identifier(info.model),
    paid: info.paid,
    ...details,
  };
  if (details) console.error('[wedding] generation failed', event);
  try {
    const { ctx, env } = getCloudflareContext();
    const binding = (
      env as unknown as {
        WEDDING_MONITOR?: { report(payload: typeof event): Promise<void> };
      }
    ).WEDDING_MONITOR;
    if (!binding) {
      if (details) console.warn('[wedding] monitor binding missing');
      return;
    }
    ctx.waitUntil(
      (async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await binding.report(event);
            return;
          } catch {
            if (attempt)
              console.error(
                '[wedding] monitor delivery failed',
                event.generation
              );
          }
        }
      })()
    );
  } catch {
    /* Local Next.js and builds may have no Worker context. */
  }
}
export function notifyWeddingGenerationFailure(info: Failure) {
  report(info, failureDetails(info));
}
export function notifyWeddingGenerationSuccess(info: {
  projectId: string;
  generationId: string;
  provider: string;
  model: string;
}) {
  report(info);
}
