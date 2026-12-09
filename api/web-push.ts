import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.js';
import {
  deleteWebPushSubscription,
  getWebPushPublicConfig,
  isAllowedWebPushEndpoint,
  isValidPushTimezone,
  saveWebPushSubscription,
} from '../server/shared/webPush.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.js';

interface SubscriptionPayload {
  endpoint?: unknown;
  keys?: {
    p256dh?: unknown;
    auth?: unknown;
  };
}

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === 'GET') {
      return jsonResponse(200, getWebPushPublicConfig());
    }
    if (req.method !== 'POST') {
      return methodNotAllowedResponse(['GET', 'POST']);
    }

    let user;
    try {
      user = await verifyFirebaseToken(req.headers.get('authorization'));
    } catch (error) {
      return jsonResponse(authErrorStatus(error), {
        error: error instanceof Error ? error.message : 'Unauthorized',
      });
    }

    const parsed = await parseJsonBody<{
      action?: unknown;
      subscription?: SubscriptionPayload;
      timezone?: unknown;
    }>(req);
    if (!parsed.ok) return parsed.response;

    const action = parsed.data.action;
    const subscription = parsed.data.subscription;
    const endpoint =
      typeof subscription?.endpoint === 'string'
        ? subscription.endpoint.trim()
        : '';
    if (!isAllowedWebPushEndpoint(endpoint)) {
      return jsonResponse(400, { error: 'Invalid push service endpoint.' });
    }

    try {
      if (action === 'unsubscribe') {
        await deleteWebPushSubscription(user.uid, endpoint);
        return jsonResponse(200, { ok: true });
      }

      if (action !== 'subscribe') {
        return jsonResponse(400, { error: 'Invalid push subscription action.' });
      }
      const p256dh =
        typeof subscription?.keys?.p256dh === 'string'
          ? subscription.keys.p256dh.trim()
          : '';
      const auth =
        typeof subscription?.keys?.auth === 'string'
          ? subscription.keys.auth.trim()
          : '';
      if (
        !/^[A-Za-z0-9_-]{80,120}$/.test(p256dh) ||
        !/^[A-Za-z0-9_-]{16,64}$/.test(auth)
      ) {
        return jsonResponse(400, { error: 'Invalid push subscription keys.' });
      }

      const candidateTimezone =
        typeof parsed.data.timezone === 'string' &&
        parsed.data.timezone.length <= 80
          ? parsed.data.timezone
          : '';
      const timezone = isValidPushTimezone(candidateTimezone)
        ? candidateTimezone
        : 'UTC';
      await saveWebPushSubscription(
        user.uid,
        endpoint,
        p256dh,
        auth,
        timezone
      );
      return jsonResponse(200, { ok: true });
    } catch (error) {
      console.error('Unable to update push subscription.');
      return jsonResponse(503, {
        error: 'Push subscription could not be saved. Please try again.',
      });
    }
  },
};
