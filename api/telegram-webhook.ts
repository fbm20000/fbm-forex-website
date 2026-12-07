import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.ts';
import { processTelegramWebhook } from '../server/shared/telegram.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') {
      return methodNotAllowedResponse(['POST']);
    }

    const parsed = await parseJsonBody(req);
    if (!parsed.ok) return parsed.response;

    const secretHeader = req.headers.get('x-telegram-bot-api-secret-token');
    const result = processTelegramWebhook(secretHeader, parsed.data);

    return jsonResponse(result.status, result.body);
  },
};
