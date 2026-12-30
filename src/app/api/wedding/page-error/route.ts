import { getCloudflareContext } from '@opennextjs/cloudflare';

import {
  pagePlatform,
  validPageSample,
} from '@/shared/wedding/page-error-schema';

const empty = (status = 204) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  if (
    req.headers.get('origin') !== origin ||
    !['same-origin', null].includes(req.headers.get('sec-fetch-site'))
  )
    return empty(403);
  if (
    req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
  )
    return empty(415);
  if (Number(req.headers.get('content-length')) > 640) return empty(413);
  try {
    const reader = req.body?.getReader();
    if (!reader) return empty(400);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0,
      text = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 640) {
        await reader.cancel();
        return empty(413);
      }
      text += decoder.decode(value, { stream: true });
    }
    const sample = JSON.parse(text + decoder.decode());
    if (!validPageSample(sample)) return empty(400);
    const platform = pagePlatform(
      (req.headers.get('user-agent') || '').slice(0, 512)
    );
    try {
      const { ctx, env } = getCloudflareContext();
      const rpc = (
        env as unknown as {
          WEDDING_MONITOR?: { pageError(input: unknown): Promise<void> };
        }
      ).WEDDING_MONITOR;
      if (rpc)
        ctx.waitUntil(
          rpc.pageError({ sample, platform }).catch(() => {
            console.warn('PAGE_SAMPLE_RPC_FAILED');
          })
        );
    } catch {
      /* Local preview and missing binding must not affect the page. */
    }
    return empty();
  } catch {
    return empty(400);
  }
}
