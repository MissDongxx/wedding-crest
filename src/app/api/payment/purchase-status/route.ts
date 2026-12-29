import { findOrderByOrderNo, OrderStatus } from '@/shared/models/order';
import { getWeddingActor } from '@/shared/models/wedding-actor';
import { isWeddingCheckoutProduct } from '@/shared/wedding/config';
import { schedulePurchase } from '@/shared/wedding/pvuv-server';

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const id = request.headers.get('x-wedding-order');
  if (
    (origin && origin !== new URL(request.url).origin) ||
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    !id ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(id)
  )
    return new Response(null, { status: 403 });
  try {
    const { user, guestOwnerId } = await getWeddingActor();
    const order =
      user || guestOwnerId ? await findOrderByOrderNo(id) : undefined;
    if (
      !order ||
      !isWeddingCheckoutProduct(order.productId) ||
      (order.userId !== user?.id && order.userId !== guestOwnerId)
    )
      return new Response(null, { status: 404 });
    if (order.status !== OrderStatus.PAID)
      return new Response(null, { status: 202 });
    return new Response(null, {
      status: 204,
      headers: {
        'x-wedding-purchase': schedulePurchase(order) ? 'server' : 'confirmed',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
