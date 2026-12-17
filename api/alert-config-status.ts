import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.js';
import {
  getOwnerAlertConfigStatus,
  setupTelegramWebhook,
} from '../server/shared/telegram.js';
import { getFirebaseAdminFirestore } from '../server/shared/firebaseAdmin.js';
import { getRegisteredUserCount } from '../server/shared/registeredUsers.js';
import { getWebPushPublicConfig } from '../server/shared/webPush.js';
import { getTradeTriggerSchedulerStatus } from '../server/shared/tradeTriggerScheduler.js';
import { getTradeTriggerWatchdogStatus } from '../server/shared/tradeTriggerWatchdog.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return methodNotAllowedResponse(['GET', 'POST']);
    }

    try {
      await verifyFirebaseToken(req.headers.get('authorization'), true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      return jsonResponse(authErrorStatus(err), { error: msg });
    }

    const url = new URL(req.url);
    if (req.method === 'GET' && url.searchParams.get('registeredUsers') === '1') {
      try {
        const registeredUsers = await getRegisteredUserCount();
        return jsonResponse(
          200,
          { registeredUsers },
          { 'Cache-Control': 'private, no-store' }
        );
      } catch (err) {
        console.error('Registered Users count request failed:', err);
        return jsonResponse(
          500,
          { error: 'Unable to load Registered Users count.' },
          { 'Cache-Control': 'private, no-store' }
        );
      }
    }

    if (req.method === 'POST') {
      const parsed = await parseJsonBody<{
        action?: unknown;
        siteUrl?: unknown;
      }>(req);
      if (!parsed.ok) return parsed.response;

      const result = await setupTelegramWebhook({
        action: parsed.data.action,
        bodySiteUrl: parsed.data.siteUrl,
        requestOriginMeta: {
          forwardedProto: req.headers.get('x-forwarded-proto') || undefined,
          host:
            req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host,
          protocol: url.protocol.replace(':', ''),
        },
      });
      return jsonResponse(result.status, result.body);
    }

    const forceRefresh = url.searchParams.get('refresh') === '1';
    const [payload, tradeTriggerScheduler, tradeTriggerWatchdog] = await Promise.all([
      getOwnerAlertConfigStatus(forceRefresh),
      getTradeTriggerSchedulerStatus(),
      getTradeTriggerWatchdogStatus(),
    ]);
    let firestoreAdminConnected = false;
    try {
      await getFirebaseAdminFirestore()
        .collection('liveChatSessions')
        .limit(1)
        .get();
      firestoreAdminConnected = true;
    } catch {
      firestoreAdminConnected = false;
    }

    return jsonResponse(200, {
      ...payload,
      tradeTriggerScheduler,
      tradeTriggerWatchdog,
      firestoreAdminConnected,
      firestoreAdminError: firestoreAdminConnected
        ? null
        : 'Firebase Admin Firestore health check failed.',
      webPushConfigured: getWebPushPublicConfig().configured,
    });
  },
};

