'use client';
const pendingKey = 'wedding_pvuv_pending_save';
const tracking = () =>
  (window as Window & { pvuv?: (action: 'event', name: string) => void }).pvuv;
const script = () => document.querySelector('script[data-site="XEewMAwP"]');
const running = new Set<string>(),
  done = new Set<string>();
function consumeSave() {
  try {
    const time = Number(sessionStorage.getItem(pendingKey));
    sessionStorage.removeItem(pendingKey);
    const elapsed = Date.now() - time;
    return elapsed >= 0 && elapsed < 120000;
  } catch {
    return false;
  }
}
function deliver(event: string) {
  try {
    const track = tracking();
    if (typeof track !== 'function') return false;
    if (event === 'project_saved') consumeSave();
    if (event === 'result_viewed' && consumeSave())
      try {
        track('event', 'project_saved');
      } catch {}
    track('event', event);
    return true;
  } catch {
    return false;
  }
}
export function pvEvent(event: string) {
  try {
    if (typeof tracking() === 'function') return deliver(event);
    if (event === 'purchase' || typeof document === 'undefined') return false;
    const el = script();
    if (el && document.readyState !== 'complete') {
      if (event === 'project_saved')
        try {
          sessionStorage.setItem(pendingKey, String(Date.now()));
        } catch {}
      el.addEventListener('load', () => deliver(event), { once: true });
    }
  } catch {}
  return false;
}
export function verifyPurchase(id: string) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || running.has(id) || done.has(id))
    return;
  try {
    if (typeof tracking() !== 'function') {
      script()?.addEventListener('load', () => verifyPurchase(id), {
        once: true,
      });
      return;
    }
  } catch {
    return;
  }
  const key = 'wedding_pvuv_purchase:' + id;
  const seen = () => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  };
  if (seen()) return;
  running.add(id);
  void (async () => {
    for (const ms of [0, 1000, 3000, 8000]) {
      if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
      if (seen()) return;
      try {
        const response = await fetch('/api/payment/purchase-status', {
          method: 'POST',
          headers: { 'x-wedding-order': id },
          cache: 'no-store',
          signal: AbortSignal.timeout(4000),
        });
        if (response.status === 403 || response.status === 404) return;
        if (response.status !== 204) continue;
        const status = response.headers.get('x-wedding-purchase');
        if (status !== 'server' && status !== 'confirmed') continue;
        if (seen()) return;
        if (status === 'confirmed' && !pvEvent('purchase')) continue;
        done.add(id);
        try {
          localStorage.setItem(key, '1');
        } catch {}
        return;
      } catch {}
    }
  })()
    .catch(() => {})
    .finally(() => running.delete(id));
}
