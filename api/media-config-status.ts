import { getCloudinaryCredentials } from '../server/shared/cloudinary.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.js';
import { getWebPushPublicConfig } from '../server/shared/webPush.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    const webPushConfig = getWebPushPublicConfig();
    return jsonResponse(
      200,
      {
        cloudinaryConfigured: Boolean(getCloudinaryCredentials()),
        webPushConfigured: webPushConfig.configured,
        ...(webPushConfig.publicKey
          ? { webPushPublicKey: webPushConfig.publicKey }
          : {}),
      },
      {
        'Cache-Control': 'public, max-age=30, s-maxage=60',
      }
    );
  },
};
