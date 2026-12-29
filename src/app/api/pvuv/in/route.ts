import { identifier, siteId } from '@/shared/wedding/pvuv-server';

const paths = new Set([
  '',
  'create',
  'pricing',
  'human-design',
  'my-designs',
  'wedding-crest-examples',
  'wedding-crest-generator',
  'wedding-monogram-maker',
  'wedding-logo-maker',
  'wedding-welcome-sign-maker',
  'table-number-maker',
  'blog',
  'blog/how-to-create-a-wedding-crest',
  'contact',
  'privacy-policy',
  'terms-of-service',
  'acceptable-use',
]);
const events = new Set([
  'pageview',
  'page_leave',
  'page_pulse',
  'file_download',
  'outbound_click',
  'exit_intent',
  'form_start',
  'form_submit',
  'not_found',
  'design_started',
  'design_submitted',
  'project_saved',
  'result_viewed',
  'unlock_viewed',
  'unlock_clicked',
  'regenerate_clicked',
  'download_clicked',
  'pack_download_started',
  'checkout_started',
  'checkout_ready',
  'checkout_failed',
  'checkout_canceled',
  'payment_failed',
  'purchase',
]);
function url(value: unknown) {
  if (typeof value === 'string')
    try {
      return new URL(value);
    } catch {}
}
function clean(value: unknown, origin: string) {
  const u = url(value);
  if (!u || u.origin !== origin) return;
  const parts = u.pathname.slice(1).split('/');
  const locale = /^(en|zh|pt-BR|it|de|fr|ko|th)$/.test(parts[0])
    ? parts.shift() + '/'
    : '';
  const path =
    parts[0] === 'design' ? 'design' : parts.join('/').replace(/\/$/, '');
  if (path === 'design' || paths.has(path)) return origin + '/' + locale + path;
}
function filter(a: Record<string, unknown> | null, origin: string) {
  const u = clean(a?.u, origin);
  if (!u || a?.s !== siteId || typeof a.e !== 'string' || !events.has(a.e))
    return;
  const safe: Record<string, unknown> = { s: siteId, e: a.e, u };
  for (const k of ['vid', 'sid']) {
    const v = a[k];
    if (typeof v === 'string' && identifier.test(v)) safe[k] = v;
  }
  for (const k of [
    'ts',
    'sw',
    'sh',
    'hi',
    'hp',
    'cl',
    'd',
    'sd',
    'et',
    'rg',
    'dc',
    'er',
  ])
    if (typeof a[k] === 'number') safe[k] = a[k];
  if (
    typeof a.lang === 'string' &&
    /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/i.test(a.lang)
  )
    safe.lang = a.lang;
  const ref = url(a.r);
  if (ref && /^https?:$/.test(ref.protocol))
    safe.r = ref.origin === origin ? clean(a.r, origin) : ref.origin + '/';
  if (a.x && typeof a.x === 'object')
    safe.x = Object.fromEntries(
      Object.entries(a.x).filter(
        ([k, v]) => /^x\d{1,3}$/.test(k) && typeof v === 'number'
      )
    );
  if (a.wv && typeof a.wv === 'object')
    safe.wv = Object.fromEntries(
      Object.entries(a.wv).filter(
        ([k, v]) =>
          ['ttfb', 'lcp', 'fcp', 'inp', 'cls'].includes(k) &&
          typeof v === 'number'
      )
    );
  return safe;
}
export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  if (
    req.headers.get('origin') !== origin ||
    req.headers.get('sec-fetch-site') === 'cross-site'
  )
    return new Response(null, { status: 403 });
  if (Number(req.headers.get('content-length')) > 65536)
    return new Response(null, { status: 413 });
  let body: string;
  try {
    const reader = req.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const decoder = new TextDecoder();
    let size = 0,
      text = '';
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const parsed = JSON.parse(text + decoder.decode());
    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (list.length > 100) return new Response(null, { status: 413 });
    const filtered = list.map((item) => filter(item, origin)).filter(Boolean);
    if (!filtered.length) return new Response(null, { status: 204 });
    body = JSON.stringify(filtered.length === 1 ? filtered[0] : filtered);
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    const res = await fetch('https://in.pvuv.ai/in', {
      method: 'POST',
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
      headers: {
        'Content-Type': 'text/plain',
        origin,
        'User-Agent': req.headers.get('user-agent') || '',
      },
    });
    if (res.status >= 300 && res.status < 400)
      return new Response(null, { status: 502 });
    if (res.status === 200) {
      const data = (await res.json().catch(() => null)) as {
        cl?: number;
      } | null;
      return Response.json(data?.cl === 1 ? { cl: 1 } : {});
    }
    return new Response(null, { status: res.ok ? 204 : res.status });
  } catch {
    return new Response(null, { status: 503 });
  }
}
