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

VIP requests use Telegram's official Login Widget to verify the account and bind
its numeric Telegram ID to the signed-in website account. Configure these values
in the Vercel project's server-side environment variables (never expose the
service-account JSON as a `VITE_` variable):

- `TELEGRAM_BOT_TOKEN`: the token for the bot used by the Telegram Login Widget.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: the full Firebase service-account JSON for
  the same Firebase project. Keep it private.
- `FIREBASE_PROJECT_ID`: optional when the project ID is available from the
  Firebase app configuration; if set, it must match the service account.

In BotFather, configure the bot's domain to match the deployed website hostname.
After deploying, publish the updated `firestore.rules` in Firebase Console.
Users keep their existing Google website account and connect Telegram from the
VIP Membership panel before requesting or redeeming VIP access.

Existing active VIP members should have their Telegram access reissued once
from Owner Studio. Reissued links use join requests and are approved only for
the member's verified Telegram account.
