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

## Linting and Tests

Run `npm run lint` for Firestore rules linting and TypeScript checks. Run
`npm test` for the unit tests and Firestore rules tests. The rules tests use the
Firestore Emulator with the isolated `demo-fbm-rules` project and require Java
25 or newer. `npm run test:unit` runs only the unit tests without starting the
emulator.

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

## Scheduled Macro Telegram Alerts

Automatic release alerts are OFF by default. The Owner Studio calendar tab has a
separate **Automatic Macro Alerts** toggle; manual **Send Now** actions remain
available while it is OFF. To send alerts to the selected channels, configure
these server-side environment variables in Vercel:

- `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` for the public channel.
- `TELEGRAM_VIP_CHAT_ID` for the single VIP channel.
- `MACRO_SCHEDULER_SECRET`: a long, unique secret used to authenticate the scheduler.

The deployed server also needs its existing Firebase Admin service-account
configuration for `economicEvents`, `macroAlertSettings`, and
`macroAlertDeliveries`. The service account also needs the
`firebaseauth.users.get` IAM permission for the owner-only Registered Users
count; the count query does not request or return user records.

Use the existing free Google Apps Script project and its one-minute time trigger.
Store `MACRO_ALERT_ENDPOINT` (the full URL
`https://<your-domain>/api/dispatch-alerts?macro=run`) and
`MACRO_SCHEDULER_SECRET` in that project's Script Properties, then have the
existing trigger call a handler like:

```js
function dispatchMacroAlerts() {
  const properties = PropertiesService.getScriptProperties();
  const response = UrlFetchApp.fetch(
    properties.getProperty('MACRO_ALERT_ENDPOINT'),
    {
      method: 'post',
      headers: {
        'x-macro-scheduler-secret': properties.getProperty('MACRO_SCHEDULER_SECRET')
      },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() >= 400) {
    throw new Error('Macro alert scheduler returned HTTP ' + response.getResponseCode());
  }
}
```

The trade watchdog uses a separate one-minute trigger. Add
`TRADE_WATCHDOG_ENDPOINT` with the full URL
`https://<your-domain>/api/dispatch-alerts?macro=watchdog`, then create another
time-driven trigger for:

```js
function dispatchTradeAlertWatchdog() {
  const properties = PropertiesService.getScriptProperties();
  const response = UrlFetchApp.fetch(
    properties.getProperty('TRADE_WATCHDOG_ENDPOINT'),
    {
      method: 'post',
      headers: {
        'x-macro-scheduler-secret': properties.getProperty('MACRO_SCHEDULER_SECRET')
      },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() >= 400) {
    throw new Error('Trade alert watchdog returned HTTP ' + response.getResponseCode());
  }
}
```

The owner must connect Telegram from the owner account and start the bot so it
can receive direct watchdog messages. A watchdog alert is sent after a trade
heartbeat is missing for over three minutes, three consecutive scheduler or
quote failures, or at least three delivery failures within ten minutes.
Notifications are deduplicated per incident, with one recovery message when
monitoring becomes healthy again. This separate trigger detects a stopped
scheduler trigger while the Apps Script project is still running; it cannot
notify if the entire Apps Script project or its triggers are disabled.

The trigger may continue polling while automatic alerts are OFF; the backend
checks the saved toggle before loading events or sending any automatic message.
No Google Cloud Scheduler job or paid scheduler service is needed.

The owner can send an eligible event immediately from Owner Studio regardless
of the automatic toggle. Manual and automatic sends share one idempotency record
per event and destination, so a manual send prevents a later automatic duplicate
and vice versa. Each destination's delivery status identifies the mode of its
current/most recent attempt as MANUAL or AUTOMATIC.
The dashboard also shows configured destinations, upcoming events, delivery
status, and retry controls for eligible failures.

The scheduler checks UTC timestamps, while event times are entered and displayed
in Ghana time (GMT). Automatic feed events are resolved with the source
timezone's daylight-saving rules. A Telegram timeout with an uncertain send
result is marked for review instead of being retried automatically, to avoid a
duplicate notification.

The existing Apps Script project is external to this repository; no Cloud
Scheduler job or new Apps Script project is required. Its trigger handler must
call the endpoint above with the shared secret.

## Automatic Trade Trigger Alerts

The same authenticated one-minute Apps Script call to
`/api/dispatch-alerts?macro=run` also checks active shared trades and dispatches
enabled trade alerts. The **Automatic Macro Alerts** toggle only controls macro
release messages; trade alerts use each trade's auto-alert settings and continue
to be checked independently.

The scheduler reads VIP entry, stop, and target levels from `vipPayloads`, so
VIP triggers use the private levels rather than the public preview. It ignores
missing or stale quotes (older than 90 seconds). Owner Studio shows the last
scheduler check, quote freshness counts, queued triggers, and recent per-channel
delivery results.

No additional server environment variables are needed. The existing
`MACRO_SCHEDULER_SECRET`, Telegram bot token, and Firebase Admin service account
are reused. The service account needs read/write access to
`sharedTrades`, `vipPayloads`, `tradeAlertDeliveries`,
`tradeTriggerScheduler`, `tradeTriggerWatchdog`, and shared-trade timeline
subcollections. Delivery records are retained for 30 days. Only confirmed-safe
failures are retried (up to five attempts within 20 minutes); partial sends and uncertain outcomes
are recorded for review and are not retried automatically to avoid duplicate
channel posts.

The watchdog counts recent delivery failures using a Firestore aggregation
query. Its `tradeAlertDeliveries` composite index is defined in
`firestore.indexes.json` and must be published to Firebase before enabling the
watchdog.

Changes to `autoTriggerCycle` in `firestore.rules` must be published through
Firebase Console separately from the Vercel deployment.

## VIP Renewal Requests

Members whose VIP status is expired or revoked can submit a renewal request from
the member panel. This records a request for owner review only; it does not
restore access or process payments. The owner must explicitly approve it in
Owner Studio. The renewal marker is cleared as part of that approval. Firestore
rules changes are separate from Vercel deployment and must be published through
Firebase Console.
