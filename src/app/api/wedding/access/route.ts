import { invalidatePostgresConnection } from '@/core/db/postgres';
import { respData, respErr } from '@/shared/lib/resp';
import {
  getWeddingAccountAccess,
  getWeddingGenerationAllowance,
} from '@/shared/models/wedding';
import {
  getWeddingActor,
  getWeddingPurchaseOwner,
} from '@/shared/models/wedding-actor';
import { getWeddingReceiptState } from '@/shared/models/wedding-checkout';
import { weddingGenerationAllowance } from '@/shared/wedding/access';

async function readAccess() {
  const actor = await getWeddingActor({ createGuest: true });
  // Only compare purchase histories when both identities are present.
  const ownerId =
    actor.user && actor.guestOwnerId
      ? await getWeddingPurchaseOwner(actor)
      : actor.ownerId;
  if (!ownerId) return respErr('Purchase your image pack to continue.', 402);
  const access = await getWeddingAccountAccess(ownerId);
  // Daily usage cannot change the decision for an inactive entitlement.
  const [allowance, receipt] = await Promise.all([
    access.active
      ? getWeddingGenerationAllowance(ownerId)
      : weddingGenerationAllowance(access, 0),
    getWeddingReceiptState(ownerId),
  ]);
  return respData({
    ...access,
    ...receipt,
    allowance,
    signedIn: Boolean(actor.user),
    identityScope: ownerId === actor.user?.id ? 'account' : 'guest',
  });
}

export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A stalled read is neither a purchase nor proof of non-payment. Drop
    // the cached handle for subsequent requests, not other in-flight work.
    return await Promise.race([
      readAccess(),
      new Promise<Response>((resolve) => {
        timer = setTimeout(() => {
          invalidatePostgresConnection();
          resolve(
            respErr('Could not confirm purchase access. Please retry.', 503)
          );
        }, 15000);
      }),
    ]);
  } catch {
    return respErr('Could not confirm purchase access. Please retry.', 503);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
