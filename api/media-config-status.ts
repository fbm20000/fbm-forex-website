import { getCloudinaryCredentials } from '../server/shared/cloudinary.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    return jsonResponse(
      200,
      {
        cloudinaryConfigured: Boolean(getCloudinaryCredentials()),
      },
      {
        'Cache-Control': 'public, max-age=30, s-maxage=60',
      }
    );
  },
};
