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
