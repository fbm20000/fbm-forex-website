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
