import { authErrorStatus, verifyFirebaseToken } from '../../server/shared/auth.ts';
import { signCloudinaryUpload } from '../../server/shared/cloudinary.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../../server/shared/http.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') {
      return methodNotAllowedResponse(['POST']);
    }

    let user;
    try {
      user = await verifyFirebaseToken(req.headers.get('authorization'), false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      return jsonResponse(authErrorStatus(err), { error: msg });
    }

    const parsed = await parseJsonBody<{ purpose?: unknown }>(req);
    if (!parsed.ok) return parsed.response;

    const signed = signCloudinaryUpload(user, parsed.data.purpose);
    if (!signed.ok) {
      return jsonResponse(signed.status, { error: signed.error });
    }

    return jsonResponse(200, signed.data);
  },
};
