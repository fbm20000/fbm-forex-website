# Timeline Security Verification

**Date:** 2026-12-22

**Scope:** Read-only review of local application source and Firestore rules. No Firebase connection, database access, deployment, or Telegram messages were used.

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | `src/App.tsx`; `firestore.rules` | `4362-4464`; `712-724` | A public trade converted to VIP retains its previous `sharedTrades/{tradeId}/timeline` documents. If those documents exist and the reviewed rules govern the app's database, anonymous users can still read them because timeline `get` only checks IDs and `list` is unconditional; neither condition checks the parent trade's VIP status. | 9/10 (source behavior; existing records and deployed rules unverified) |
| 2 | ⚪ LOW | `src/firebase.ts`; `firebase-applet-config.json`; `firebase.json` | `8`; `6`; `3-9` | The app selects a named Firestore database, while the repository Firebase CLI configuration assigns `firestore.rules` to `(default)`. The repository alone therefore does not prove that these rules are deployed to the database used by the app. | 10/10 (local configuration only) |

## Paths and access

- **Public timeline:** `sharedTrades/{tradeId}/timeline/{eventId}`. Public clients subscribe through `subscribePublicTradeTimeline` in `src/App.tsx`; anonymous reads are allowed by the reviewed rules (`firestore.rules:712-714`). Timeline events can contain notes, pips, breakeven flags, and image URLs (`firestore.rules:172-190`).
- **VIP timeline:** The timeline is an array inside `vipPayloads/{tradeId}`, not a separate public timeline collection. VIP clients load the payload with `getDoc`; the app does not subscribe to a separate VIP timeline collection (`src/App.tsx:1476-1538`). Anonymous reads are denied by the reviewed rules: payload `get` requires `isAdmin()` or `isVipMember()` (`firestore.rules:738-745`).
- **Creation:** Public trade creation and updates write to `sharedTrades/{tradeId}/timeline/{eventId}`; VIP creation and updates write to `vipPayloads/{tradeId}.timeline` (`src/App.tsx:4125-4205`, `4614-4678`). The server scheduler follows the same split (`server/shared/tradeTriggerScheduler.ts:472-541`).
- **Public-to-VIP conversion:** `handleUpdateTradeDetails` creates/updates the VIP payload and updates the shared trade, but does not delete or migrate its existing public timeline subcollection (`src/App.tsx:4362-4430`). Under the reviewed rules, existing documents remain anonymously readable. Their actual existence is unverified.
- **VIP-to-public conversion:** The public branch writes a public timeline event and deletes the VIP payload; it does not migrate the embedded VIP timeline into the public subcollection (`src/App.tsx:4432-4464`).
- **Archives/other timeline collections:** No `publicTimeline`, `vipTradeTimelineArchives`, or other timeline-named collection was found in the repository source or rules. Unmatched paths are denied by the global catch-all if these rules apply (`firestore.rules:4-6`). Database contents were not inspected.

## Verification limits

The initial findings describe local source and local configuration only. No claim is made about which rules are currently deployed, whether any prior public timeline documents exist, or whether archived documents exist outside the repository. The initial audit found that the then-current public/private design separated public subcollection events from VIP payload events without making old public timeline documents inaccessible after conversion.

## Remediation follow-up

The local source now checks that a timeline's parent exists and has a boolean `isVip` value. Public reads require `isVip == false`; admin and active approved VIP reads are allowed for valid VIP parents. Public-to-VIP conversion retains the public timeline, and VIP-to-public conversion retains the protected VIP payload without copying its timeline into the public collection. Authorized views merge the retained histories by event ID. These changes have not been deployed.

The Firestore rules emulator tests were added but could not run because the installed JDK is version 21 while the installed Firebase CLI requires JDK 25 or newer. The app uses the named database, but `firebase.json` still assigns rules only to `(default)`; changing that configuration requires separate approval.

## Telegram Trade-Card Review

**Date:** 2026-12-22

**Scope:** Read-only review of Telegram card rendering, API adapters, VIP masking, public teaser dispatch, and local tests. No Firebase connection, Telegram API call, deployment, or message was used.

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `server/shared/tradeTriggerScheduler.ts`; `server/shared/telegram.ts` | `241`, `244`, `2366`, `2473`, `3694` | VIP-specific `snapshotUrl` and `outcomeImageUrl` are loaded from the VIP payload. Valid custom image URLs bypass the generated renderer's masking and the same `tradePhotoSource` is sent with public VIP teaser messages. If a VIP custom image contains private levels or pips, they can be revealed publicly. | 9/10 (code path confirmed; configured image contents not inspected) |
| 2 | 🟡 MEDIUM | `src/utils/telegramPreview.ts`; `src/utils/signalCardSvg.ts`; `server/shared/telegram.ts` | `500`, `351`, `378`, `3694` | The VIP public teaser text reports a combined settled-pips total, while the shared outcome-card image renders partial and result pips as separate rows. This exposes a component breakdown beyond the text teaser; confirm that this breakdown is permitted for public teasers. | 8/10 (rendered fields and routing confirmed; disclosure policy not specified) |

### Confirmed behavior

- Generated signal cards suppress entry, stop-loss, and TP levels at `src/utils/signalCardSvg.ts:165`, and distance at `src/utils/signalCardSvg.ts:171`. The Telegram dynamic-card path omits private levels at `server/shared/telegram.ts:2327` and passes the VIP flag at `server/shared/telegram.ts:2324`.
- Generated TP1 outcome cards suppress `floatingPips` for VIP trades in dispatch at `server/shared/telegram.ts:2484` and in the renderer at `src/utils/signalCardSvg.ts:320`. The scheduler supplies genuine `floatingPips` at `server/shared/tradeTriggerScheduler.ts:308`; for active profit-trigger states it also sets `resultPips` from those same live metrics at `server/shared/tradeTriggerScheduler.ts:370` and `server/shared/tradeTriggerScheduler.ts:378`.
- Pending distance is rendered only when explicitly supplied and only for pending orders. TP1 secured, floating, and result values use separate fields and labels; `resultPips` is not relabeled as floating for TP1.
- New card fields are optional. Existing Telegram text construction, channel routing, custom-image precedence, and renderer fallback order were not changed by this card work.
- The public card APIs render request-supplied values and use the request's `isVip` flag; they do not read VIP trade data. Treat that flag as a display hint, not authorization.

### Validation

- Focused card, Telegram, and scheduler tests: 24/24 passed.
- `npm run lint`: passed.
- `npm run build`: passed; existing Vite `__dirname` and large-chunk warnings remain.
- `git diff --check`: passed.
- Dispatch-level tests do not verify public photo routing for VIP custom-image sources. No live Telegram or Firebase behavior was verified.

**Verdict:** NOT READY FOR DEPLOYMENT REVIEW until VIP custom images are confirmed public-safe or prevented from being reused for public teasers, and the allowed visibility of the outcome-pips breakdown is confirmed.

## Final Deployment-Readiness Review

**Date:** 2026-12-23

**Scope:** Read-only review of the current local worktree, card renderers, Telegram dispatch, timeline protections, deletion/tombstone rules, and deployment configuration. No deployment, staging, code fix, or live Telegram operation was performed.

### Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🔴 HIGH | `server/shared/telegram.ts`; `src/utils/telegramPreview.ts` | `2417`, `2524-2525`, `2585`, `2705`, `3675-3683`; `297-323` | A missing `body.isVip` becomes `false`. The image path fails closed, but the text path does not: `isVipTradeAlert` remains false, and the formatter hides levels only when `input.isVip` is true. A public dispatch can therefore send entry, stop, targets, and notes from an unclassified trade. The dispatch regression tests assert image sources, not message text. | 9/10 (path confirmed; no live payloads inspected) |
| 2 | 🔴 HIGH | `firestore.rules`; `src/App.tsx`; `src/components/SharedTradesView.tsx` | `130-171`, `665-666`; `885-920`; `892`, `1187-1215` | `sharedTrades` documents are publicly readable. The rules permit an absent `isVip` flag and do not require VIP levels to be masked when `isVip == true`. The app maps an absent flag to `false` and `isUnlocked: true`, then masks levels only for classified locked VIP trades. A legacy or malformed VIP document with private levels in the public document can thus expose those values via direct Firestore reads and the website. Existing data was not inspected. | 9/10 (rules and client behavior confirmed; affected records unverified) |
| 3 | 🟡 MEDIUM | `server/shared/tradeTriggerScheduler.ts`; `server/shared/telegram.ts`; `src/utils/telegramPreview.ts`; `src/utils/signalCardSvg.ts` | `365-378`, `2546-2547`; `500-510`; `352-386` | VIP public teaser text can include `resultPips` for `IN_PROFIT`; the scheduler sets that field from current floating metrics for profit-trigger states. VIP outcome images also render secured and result pips separately, although teaser text presents a combined total. The allowed public disclosure of live/settled pips and their component split remains unconfirmed. | 9/10 (data flow and rendering confirmed; disclosure policy unknown) |
| 4 | 🟡 MEDIUM | `src/components/SharedTradesView.tsx` | `197`, `1330`, `1965-2037`, `2118-2128` | The chart modal stores a full trade object and renders its images/timeline from that snapshot. No access-change effect clears or re-resolves it. If VIP access expires or the account changes while the modal is open, previously loaded VIP images and timeline context may remain visible in the page. | 8/10 (state/render path confirmed; entitlement-change scenario not runtime-tested) |
| 5 | 🟡 MEDIUM | `server/shared/tradeTriggerScheduler.ts`; `src/App.tsx` | `640-681`, `720-760`; `4937-4947` | The queue transaction checks the tombstone before creating a new delivery, but pending deliveries are claimed and dispatched without rechecking the trade tombstone. Deleting a trade does not cancel its existing pending scheduler delivery, so a queued alert may be sent after deletion. | 9/10 (source path confirmed) |
| 6 | ⚪ LOW | `src/utils/shareCardCanvas.ts`; `src/components/SharedTradesView.tsx`; `src/App.tsx` | `501-503`; `1124-1128`; `4409`, `4442` | Risk percentage remains in the public shared-trade document and is displayed on locked VIP views/cards. The current card test explicitly expects this. Confirm that risk percentage is an approved public teaser field. | 10/10 (local behavior confirmed; policy not established) |

### Controls that passed source review

- **VIP custom-image dispatch:** Explicitly classified VIP signals and outcomes retain the original custom image for VIP delivery and use a masked generated card or text-only fallback for public delivery. Explicit non-VIP custom images retain existing behavior. Dispatch tests capture actual Telegram photo URLs/uploaded PNG bytes. Missing/ambiguous classification protects the image, but not the message text (finding 1). The text-only test covers a status that suppresses images; it does not force renderer failure.
- **Trade-card rendering:** Pending LIMIT orders display `PENDING ORDER`; active market trades display `LIVE TRADE`. Floating, secured, and final-result values use separate labels; VIP renderers suppress supplied floating pips. Signal/outcome API fields remain optional and legacy URL shapes are tested. Website recap-card rendering remains covered.
- **Timeline access:** `canReadTradeTimeline` requires a live parent, valid boolean `isVip`, and no tombstone; public access requires `isVip == false`, while admin/active VIP access is allowed. Public-to-VIP conversion retains the public subcollection but rules restrict reads. VIP-to-public conversion retains the VIP payload without copying its timeline into the public subcollection. The app merges authorized histories by event ID. No separate VIP timeline archive collection or archive migration tool was found.
- **Deletion:** App deletion removes the shared trade and VIP payload and creates a matching tombstone in one batch. Rules require a previously absent tombstone, absent post-write trade and payload, and matching `tradeId`; create/update paths reject tombstoned IDs. The Admin scheduler transaction reads the tombstone before trade/delivery writes and stops when present. The pending-delivery gap is listed above.
- **Custom database configuration:** Local `firebase.json` maps the same rules file to `ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980` and `(default)`; `firebase-applet-config.json` selects the named database. This is local consistency only, not proof of the live deployment target.

### Validation and worktree

- `npm run test:unit`: 105/105 passed.
- `npm run lint`: passed.
- `npm run build`: passed; existing Vite `__dirname` and large-chunk warnings remain.
- `git diff --check`: passed.
- `npm run test:rules`: not run to completion; Firebase CLI 16.0.0 refused the installed JDK 21 and requires JDK 25. The Firestore emulator tests therefore provide no runtime evidence. They initialize the default database, not the app's named database.
- **Important test-side-effect limitation:** The unit suite imports `src/utils/forexMath.ts`, which imports `src/firebase.ts`; that module invokes `getDocFromServer` for `test/connection` at module load. The suite may therefore have attempted a live Firestore read despite the read-only audit restriction. Whether it completed cannot be determined from local output. Do not interpret this as live rules verification.
- Worktree at audit start: branch `main`, `HEAD c5cb9ce8021591e5c66f868bd55ee792d32cefd2`, relative to the local `origin/main` tracking ref 3 commits ahead and 0 behind. No staged files. There were 19 modified tracked files and four untracked files; all mapped to website cards, Telegram cards/security, timeline security, deletion/tombstones, or their tests. Three ahead commits contained only `SECURITY-REVIEW.md` documentation. No fetch was performed, so the remote-tracking comparison may be stale.

### Deployment prerequisites and verdict

1. Resolve the HIGH classification and public-document exposure findings. Audit/backfill existing shared trades so every record has explicit classification and no VIP-only fields in the public document.
2. Confirm whether VIP live/settled pips and risk percentage are allowed public teaser data; otherwise mask them consistently in text, images, database projections, and website cards.
3. Prevent stale VIP modal content and pending scheduler deliveries from surviving entitlement revocation or trade deletion.
4. Run the Firestore rules suite under a supported JDK against the local emulator. Confirm the intended Firebase project and named database ID, and deploy rules to that exact database only after review. No live database or deployed rules were verified here.
5. Remove or guard the module-level Firestore connectivity probe before running unit tests in an audit environment that forbids live Firebase access.

**Verdict:** NOT READY — BLOCKING ISSUES FOUND.

## HIGH-Priority VIP Privacy Remediation

**Date:** 2026-12-23

The two HIGH findings above have been addressed in the local worktree:

- Telegram trade alerts now require `isVip` to be an explicit boolean before any public-channel delivery. Explicit public trades retain their existing message and image behavior; VIP delivery and masked public teasers remain intact.
- Public shared-trade reads now require an explicit classification. Public VIP teaser queries are constrained to fully masked levels/notes and null image fields; the website filters invalid projections and masks VIP fields whenever access is unavailable. New VIP public projections write the required mask values.

Focused Telegram dispatch and website-visibility tests passed (14/14), as did lint, TypeScript checks, build, and `git diff --check`. Firestore rules tests could not start because the installed Firebase CLI requires JDK 25 and only JDK 21 is available. The emulator was not started; no live Firebase, Telegram, migration, or deployment operation was performed.

Legacy records with missing or malformed classification, or VIP records without the complete public mask, are intentionally excluded from public website reads. No data migration was performed. Authorized owner/active-VIP reads continue through the privileged path, but legacy records remain subject to their existing data quality and payload availability.

## Owner Telegram Delivery Outbox

**Date:** 2026-12-29

**Scope:** Read-only source review of the owner completion transaction, pending delivery outbox, scheduler claim/settle flow, Firestore rules, public/VIP routing, and focused unit tests. No Firebase connection, production rules deployment, Telegram call, or message was used.

### External-send ambiguity

Telegram does not provide an external-send idempotency key for this trade-alert flow. A successful Telegram send followed by a lost response, timeout, or network failure is therefore ambiguous.

- **Lost alert:** The Telegram API may not have accepted the message, but the client/server response was lost. The delivery is marked UNKNOWN and is intentionally not retried.
- **Duplicate alert:** The Telegram API may have accepted and sent the message, but the response was lost. Retrying UNKNOWN could send the same trade outcome again.

The current policy chooses at-most-once external delivery for ambiguous outcomes: UNKNOWN is terminal and never automatically retried. This avoids duplicate trade alerts, but it can leave a completed trade without its Telegram outcome alert. This limitation cannot be eliminated without a Telegram API idempotency mechanism or a separate reconciliation process that can prove external send status.

### Confirmed protections

- Owner completion persists the trade status/timeline and a PENDING `tradeAlertDeliveries/{eventId}` record in the same web Firestore transaction.
- Owner direct API dispatch uses the PENDING record's `schedulerEventId`, claims it atomically to SENDING, sends, then settles SENT/FAILED/PENDING/UNKNOWN.
- Scheduler pending-delivery queries are independent of the trade remaining ACTIVE. A CLOSED_WIN PENDING delivery remains recoverable.
- Claim transactions read the delivery and tombstone, set SENDING with a lease, and return a claim only to the winning worker.
- Active leases block concurrent owner/scheduler claims. Expired leases become UNKNOWN and are not retried.
- UNKNOWN records are excluded from PENDING queries and never automatically retried.
- Explicit retryable HTTP failures become PENDING with retryAt. Permanent failures become FAILED and do not loop.
- Existing public/VIP target-channel routing and VIP masking are unchanged.
- Owner event IDs are stable for the milestone and updatedAt. Scheduler event IDs remain unchanged.
- Owner and scheduler completion status/updatedAt comparisons prevent the other path from applying a stale completion after one path wins.
- The owner direct dispatch now includes schedulerEventId even for TP1 completions, so TP1 direct dispatch claims the same PENDING record and scheduler skips it.

### Remaining limitations

- Firestore emulator transaction concurrency was not runtime-tested locally because JDK 21 is installed and the Firebase CLI requires JDK 25.
- Concurrent claim tests use deterministic lock harnesses; they prove the one-winner control flow but do not replace a real concurrent Firestore transaction emulator.
- The rules test suite does not currently contain tradeAlertDeliveries unauthorized-create/update/delete/settlement cases.
- A real Telegram response-loss scenario cannot be proven exactly-once or exactly-zero without Telegram API idempotency.
- A PENDING owner delivery can remain if the owner browser never reaches the API; scheduler recovery is available only if the PENDING record exists and the scheduler runs.

### JDK 25 emulator validation plan

1. Install/use Temurin JDK 25 without changing production configuration.
2. Start only the Firestore emulator with demo project `demo-fbm-rules`.
3. Use a temporary emulator config containing one Firestore entry:
   - database `(default)`
   - rules `firestore.rules`
4. Run `npm run test:rules`.
5. Add/execute tradeAlertDeliveries rules cases for anonymous and regular-user create/update/delete/read/settlement denial, owner create success, owner read/update/delete denial, and server Admin SDK bypass behavior.
6. Confirm the emulator loaded `firestore.rules`; fail immediately if the emulator warns that rules were not found or that all reads/writes are allowed.
7. Do not use the production project ID or production credentials.

## Final Pre-Push Security and Regression Audit

**Date:** 2026-12-29

**Scope:** Read-only review of the current local worktree, complete tracked diff, Telegram/privacy paths, bot separation, watchdog behavior, single-target TP logic, owner/scheduler completion, durable delivery outbox, emulator tests, and current Git state. No production Firebase access, Telegram message, deployment, commit, push, or data change was performed.

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `server/shared/tradeTriggerScheduler.ts`; `api/dispatch-alerts.ts`; `netlify/functions/dispatch-alerts.ts` | `853-920`; `44-70`; `43-69` | Telegram external-send ambiguity remains. A lost response may mean the alert was sent or not sent. UNKNOWN is intentionally terminal to avoid duplicate alerts, so an alert can be lost. | 10/10 |
| 2 | 🟡 MEDIUM | repository-wide bot configuration | `.env.example:16`; source search | Exact `@FBMForexAssistantBot` account identity cannot be confirmed from repository source. `TELEGRAM_BOT_USERNAME` is environment-configured; the exact bot name is absent from source. | 9/10 |
| 3 | 🟡 MEDIUM | `src/utils/shareCardCanvas.ts` | `168-198` | Closed share-card canvas status remains `CLOSED WIN` for single-target FULL TP because the renderer has no outcome hint/timeline context. Website timeline/status labels show FULL TP HIT, but share-card PNG may not. | 9/10 |
| 4 | 🟡 MEDIUM | `server/shared/tradeTriggerScheduler.test.ts`; `src/utils/tradeCompletionClaim.test.ts` | completion race tests | Owner/scheduler completion races use deterministic status/updatedAt harnesses, not a real concurrent Firestore completion transaction emulator. Real delivery claim concurrency is emulator-tested. | 9/10 |
| 5 | ⚪ LOW | session temporary files; generated logs | outside repository; `firestore-debug.log` | Emulator generated ignored `firestore-debug.log`; temporary single-database config/MSI/ZIP/log remain outside the repository session files. No tracked temporary config remains. | 10/10 |

### Confirmed protections

- Owner and scheduler completion paths share status/updatedAt comparisons and tombstone checks.
- Owner completion transaction creates trade status/timeline and PENDING delivery atomically.
- Owner direct API and scheduler both claim the same PENDING delivery with PENDING→SENDING transaction.
- Only the winning claim worker can send.
- Active SENDING lease blocks another claim.
- Expired SENDING lease becomes UNKNOWN and is never retried.
- UNKNOWN is never automatically claimed.
- Explicit retryable HTTP failures return PENDING with retryAt.
- Permanent failures become FAILED.
- CLOSED_WIN PENDING delivery remains recoverable after the trade closes.
- Tombstoned trades are blocked before and after claim.
- Public/VIP target routing remains FREE_ONLY/VIP_ONLY.
- VIP custom images are retained for VIP and replaced with generated public cards/text-only public fallback.
- Public teaser text uses approved public fields and does not include private notes, entry, SL, TP, or VIP timeline details.
- Watchdog sends monitoring reports only to the owner's linked private Telegram account.
- Exact public and VIP channel IDs are source-configured; `TELEGRAM_VIP_CHAT_ID_2` exists only in `.env.example` and is not referenced by source.
- Single-target live monitoring emits internal TP2_HIT, scheduler emits FULL_TP_HIT, and the website timeline/status labels FULL TP HIT.
- Two-target TP1→TP2 behavior remains intact.
- SL priority and pending LIMIT behavior remain covered by unit tests.
- Real named-database Admin SDK delivery emulator tests passed 8/8.
- Rules emulator suite passed 12/12 under JDK 25.
- Full unit suite passed 143/143.
- Lint, root TypeScript, Functions typecheck, build, and diff check passed.

### Remaining limitations

- Telegram external-send ambiguity cannot be eliminated without Telegram API idempotency or a reconciliation process that proves external send status.
- Exact `@FBMForexAssistantBot` account identity cannot be confirmed from repository source.
- Real owner/scheduler completion transaction concurrency was not emulator-tested; completion races use deterministic harnesses.
- Share-card canvas closed status has no outcome hint/timeline context and remains CLOSED WIN for single-target FULL TP.
- Current shell Java is 21; the emulator process used JDK 25. JDK 25 target remains extracted and verified.
- A PENDING owner delivery can remain if the browser never reaches the owner API; scheduler recovery is available only when the PENDING record exists and scheduler runs.

### Push readiness

Current changes are safe to prepare for push from local source/test evidence, with known limitations:

- External Telegram ambiguity remains.
- Exact bot account identity remains external/unconfirmed.
- Real completion transaction concurrency remains harness-only.
- Share-card canvas closed single-target display remains CLOSED WIN.

No critical source defect was found in the current owner/scheduler claim architecture, rules, tombstone, routing, or privacy paths.
