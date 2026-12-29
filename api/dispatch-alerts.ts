import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.js';
import {
  dispatchOwnerAlerts,
  type DispatchPayload,
} from '../server/shared/telegram.js';
import { handleMacroAlertRequest } from '../server/shared/macroAlertScheduler.js';
import {
  claimPendingDelivery,
  settleOwnerDelivery,
} from '../server/shared/tradeTriggerScheduler.js';
import { getFirebaseAdminFirestore } from '../server/shared/firebaseAdmin.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (new URL(req.url).searchParams.has('macro')) {
      return handleMacroAlertRequest(req);
    }

    if (req.method !== 'POST') {
      return methodNotAllowedResponse(['POST']);
    }

    let ownerUser;
    try {
      ownerUser = await verifyFirebaseToken(req.headers.get('authorization'), true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      return jsonResponse(authErrorStatus(err), { error: msg });
    }

    const parsed = await parseJsonBody<DispatchPayload>(req);
    if (!parsed.ok) return parsed.response;

    const url = new URL(req.url);
    const eventId =
      typeof parsed.data.schedulerEventId === 'string'
        ? parsed.data.schedulerEventId
        : undefined;
    const firestore = eventId ? getFirebaseAdminFirestore() : undefined;
    const claimed = eventId && firestore
      ? await claimPendingDelivery(
          firestore,
          firestore.collection('tradeAlertDeliveries').doc(eventId),
          Date.now()
        )
      : null;
    if (eventId && !claimed) {
      return jsonResponse(200, { ok: true, skipped: true });
    }
    const result = await dispatchOwnerAlerts({
      ownerUser,
      body: claimed?.payload ?? parsed.data,
      requestOriginMeta: {
        forwardedProto: req.headers.get('x-forwarded-proto') || undefined,
        host: req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host,
        protocol: url.protocol.replace(':', ''),
      },
    });
    if (eventId && firestore && claimed) {
      await settleOwnerDelivery(
        firestore,
        eventId,
        claimed.attempts,
        claimed.createdAt,
        Date.now(),
        result.body
      );
    }

    return jsonResponse(result.status, result.body);
  },
};
