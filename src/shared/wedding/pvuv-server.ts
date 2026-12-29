import { after } from 'next/server';

import type { Order } from '@/shared/models/order';

export const siteId = 'XEewMAwP';
export const identifier =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function attribution(request: Request) {
  if (!process.env.PVUV_INGEST_TOKEN?.trim()) return;
  const visitor = request.headers
    .get('cookie')
    ?.match(/(?:^|;\s*)_pv_id=([^;]+)/)?.[1];
  if (visitor && identifier.test(visitor))
    return { visitor, event: crypto.randomUUID() };
}

export function schedulePurchase(order: Order) {
  const token = process.env.PVUV_INGEST_TOKEN?.trim();
  if (order.status !== 'paid' || !token) return false;
  try {
    const info = JSON.parse(order.checkoutInfo || '{}')?._pvuv;
    if (
      typeof info?.visitor !== 'string' ||
      !identifier.test(info.visitor) ||
      typeof info.event !== 'string' ||
      !identifier.test(info.event)
    )
      return false;
    after(async () => {
      const body = JSON.stringify({
        events: [
          {
            name: 'purchase',
            visitor_id: info.visitor,
            id: info.event,
            ts: order.paidAt?.getTime?.(),
          },
        ],
      });
      for (const ms of [0, 500, 2000]) {
        if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
        try {
          const response = await fetch(
            'https://api.pvuv.ai/v1/sites/' + siteId + '/events',
            {
              method: 'POST',
              redirect: 'manual',
              cache: 'no-store',
              signal: AbortSignal.timeout(3000),
              headers: {
                Authorization: 'Bearer ' + token,
                'Content-Type': 'application/json',
              },
              body,
            }
          );
          if (response.ok) {
            const result = (await response.json()) as {
              accepted?: number;
              duplicate?: number;
            };
            if (result.accepted || result.duplicate) return;
          } else if (response.status < 500 && response.status !== 429) break;
        } catch {}
      }
      console.warn('[PVUV] purchase delivery not confirmed');
    });
    return true;
  } catch {
    return false;
  }
}
