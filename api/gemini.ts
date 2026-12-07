import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.ts';
import {
  generateDeskInsight,
  type GeminiRequestBody,
} from '../server/shared/gemini.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') {
      return methodNotAllowedResponse(['POST']);
    }

    try {
      await verifyFirebaseToken(req.headers.get('authorization'), false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      return jsonResponse(authErrorStatus(err), { error: msg });
    }

    const parsed = await parseJsonBody<GeminiRequestBody>(req);
    if (!parsed.ok) return parsed.response;

    const result = await generateDeskInsight(parsed.data);
    if (!result.ok) {
      return jsonResponse(result.status, { error: result.error });
    }

    return jsonResponse(200, {
      ok: true,
      text: result.text,
      model: result.model,
    });
  },
};
