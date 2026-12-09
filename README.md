<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/3537127e-86b0-450f-bc16-4caca9550980

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Firestore Security Rules

Vercel deploys the application code, but does not publish Firestore security rules.
When a change updates Firestore access, publish the repository's `firestore.rules`
in Firebase Console under **Firestore Database → Rules** as a separate step.

## Telegram Account Linking

Users sign in with Google, then select **Connect Telegram** in the account panel.
The website creates a five-minute, one-use link to the bot. After the user presses
Start, the authenticated Telegram webhook links the sender's numeric Telegram ID
to that Firebase account. Firestore stores only the token hash, not the raw link
token.

The legacy Telegram Login Widget remains available temporarily as a fallback.
Configure these values in the Vercel project's server-side environment variables
(never expose the service-account JSON as a `VITE_` variable):

- `TELEGRAM_BOT_TOKEN`: the token for the Telegram bot.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: the full Firebase service-account JSON for
  the same Firebase project. Keep it private.
- `FIREBASE_PROJECT_ID`: optional when the project ID is available from the
  Firebase app configuration; if set, it must match the service account.

The existing bot webhook must be configured for the deployed
`/api/telegram-webhook` URL so it receives private `/start` messages. The legacy
widget fallback still requires the bot's website domain to be configured in
BotFather. No new environment variables are required.

Users keep their existing Google account, Telegram links, VIP records, and invite
codes. They connect Telegram before requesting or redeeming VIP access.

Existing active VIP members should have their Telegram access reissued once
from Owner Studio. Reissued links use join requests and are approved only for
the member's verified Telegram account.

## Background Web Push Alerts

Background alerts are opt-in per browser/device and require HTTPS, a registered
service worker, and browser notification permission. They contain only generic
public updates; VIP-only signal details are excluded. They respect each member's
alert categories, symbol filters, quiet hours, and device timezone.

To enable delivery, configure these server-side environment variables in Vercel:

- `WEB_PUSH_PUBLIC_KEY`: public VAPID key (safe to serve to browsers).
- `WEB_PUSH_PRIVATE_KEY`: private VAPID key (keep secret; never use a `VITE_` prefix).
- `WEB_PUSH_SUBJECT`: contact URI for the VAPID application, such as a `mailto:` address.

Generate a VAPID key pair with `npx web-push generate-vapid-keys` in a trusted
local terminal and copy the values directly into Vercel; do not commit them.
Without all three variables, the app reports push as unconfigured and users
cannot subscribe. Firebase Admin Firestore must also be initialized with write
access to `webPushSubscriptions` and read access to user alert preferences.

## VIP Renewal Requests

Members whose VIP status is expired or revoked can submit a renewal request from
the member panel. This records a request for owner review only; it does not
restore access or process payments. The owner must explicitly approve it in
Owner Studio. The renewal marker is cleared as part of that approval. Firestore
rules changes are separate from Vercel deployment and must be published through
Firebase Console.
