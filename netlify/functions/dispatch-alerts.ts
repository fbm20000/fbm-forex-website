import { authErrorStatus, verifyFirebaseToken } from '../../server/shared/auth.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../../server/shared/http.ts';
import {
  dispatchOwnerAlerts,
  type DispatchPayload,
} from '../../server/shared/telegram.ts';
import { handleMacroAlertRequest } from '../../server/shared/macroAlertScheduler.ts';

export default async function handler(req: Request): Promise<Response> {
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
  const result = await dispatchOwnerAlerts({
    ownerUser,
    body: parsed.data,
    requestOriginMeta: {
      forwardedProto: req.headers.get('x-forwarded-proto') || undefined,
      host: req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host,
      protocol: url.protocol.replace(':', ''),
    },
  });

  return jsonResponse(result.status, result.body);
}
