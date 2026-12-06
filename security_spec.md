# Security Specification & Payload-First TDD (`fbm forex`)

## 1. Data Invariants
1. **Owner-Only Publishing Authority**: Only the verified website owner (`ma12mobright@gmail.com` with `email_verified == true` or explicit `/admins/{uid}` document) can create, edit, toggle `autoTriggerAlerts`, update outcomes, or delete `sharedTrades`, `vipPayloads`, `deskPosts`, `economicEvents` (including `pauseTrading`, `actual`, and `actualTone`), and `socialChannels`.
2. **True VIP Isolation**: VIP-gated setups store masked placeholders on `sharedTrades/{tradeId}` while actual entry, stop-loss, targets, notes, and chart URLs reside in `/vipPayloads/{tradeId}`, readable strictly by `isAdmin()` or verified users whose `/vipMembers/{uid}.status == 'APPROVED'`.
3. **VIP Self-Request Locking**: Authenticated verified users may submit a `PENDING` VIP request only for their own `uid`; only `isAdmin()` may transition `status` to `APPROVED` or `REVOKED` or list all VIP requests.
4. **Private Owner Studio Isolation**: `ownerDrafts`, `alertSubscribers`, and `alertDispatches` are strictly restricted to the verified owner on `get` and `list` (with zero DB reads in `allow list`).
5. **Identity & PII Isolation**: `userProfiles/{userId}` stores only public handle/display name; email PII is isolated in `userProfiles/{userId}/private/info` readable and writable solely by `request.auth.uid == userId`.
6. **Atomic Like Synchronization**: Reactions in `sharedTrades/{tradeId}/likes/{userId}` and `deskPosts/{postId}/likes/{userId}` execute atomically in a batch with parent `likesCount` updates (`existsAfter` / `getAfter` gate).
7. **Server-Side Alert Dispatch Auth**: `/api/dispatch-alerts` verifies the caller's Firebase ID token (`RS256` against Google public X.509 certs) and enforces `email_verified === true && email === 'ma12mobright@gmail.com'` before invoking Telegram/email providers.
8. **Timed Live Q&A Chat Governance**: Only `isAdmin()` can create, extend (`expiresAtMs`, `durationMinutes`, `extensionCount`), end (`status: 'ENDED'`), or delete `liveChatSessions` or delete chat messages. Verified users (`email_verified == true`) can post `MESSAGE` items with `senderRole: 'TRADER'` only while parent `status == 'LIVE'` and `request.time.toMillis() < expiresAtMs`.
9. **Immutable Trade Lifecycle Timeline & VIP Isolation**: Non-VIP trade lifecycle entries live in `/sharedTrades/{tradeId}/timeline/{eventId}` (immutable, owner-created only, verified non-VIP parent via `getAfter`). VIP trade lifecycle logs stay strictly inside `/vipPayloads/{tradeId}` (`timeline` array capped at 30 items, readable only by `isAdmin()` or approved `isVipMember()`).
10. **Owner-Only Scheduled Broadcast Campaigns & Rotation Messages**: `/scheduledCampaigns/{campaignId}` and `/scheduledCampaigns/{campaignId}/messages/{messageId}` are readable, listable, creatable, updatable, and deletable exclusively by `isAdmin()` (with `isBootstrappedAdminEmail()` for zero-DB-read `list` queries, strict `authorId == request.auth.uid`, HTTPS-only `ctaUrl`/`imageUrl`, and `existsAfter` parent check on message creation).

## 2. Adversarial "Dirty Dozen" Attack Payloads
1. Regular user attempts `get` on `vipPayloads/trd_vip_1` without an `APPROVED` `/vipMembers/{uid}` record -> `PERMISSION_DENIED`.
2. Regular user attempts `create` on `vipMembers/{uid}` with `status: 'APPROVED'` -> `PERMISSION_DENIED` (`status == 'PENDING'` enforced).
3. Regular user attempts `update` on `vipMembers/{uid}` to self-approve -> `PERMISSION_DENIED` (`isAdmin()` required).
4. Regular user attempts `list` on `vipMembers` or `vipPayloads` -> `PERMISSION_DENIED`.
5. Regular user attempts `create` or `update` on `economicEvents/evt_1` -> `PERMISSION_DENIED`.
6. Regular user attempts `create` or `list` on `alertDispatches` -> `PERMISSION_DENIED`.
7. Regular user attempts `create`, `update` (levels/outcome), or `delete` on `sharedTrades/trd_1` -> `PERMISSION_DENIED`.
8. Regular user attempts `list` or `get` on `ownerDrafts` or `alertSubscribers` -> `PERMISSION_DENIED`.
9. Unverified email matching owner email attempts admin write or `/api/dispatch-alerts` call -> `PERMISSION_DENIED` / `HTTP 403`.
10. Shadow field injection (`isAdmin: true`) on `userProfiles/{uid}` or `vipMembers/{uid}` -> `PERMISSION_DENIED` (`hasOnly` rejects).
11. Cross-user PII read on `userProfiles/otherUid/private/info` -> `PERMISSION_DENIED`.
12. Desynchronized like without batch parent update or oversized payload -> `PERMISSION_DENIED`.
13. Regular user attempts to create/extend/end `liveChatSessions/{id}`, spoof `senderRole: 'OWNER'` or `kind: 'SYSTEM'`, or post a message after `expiresAtMs` / when `status == 'ENDED'` -> `PERMISSION_DENIED`.
14. Regular user attempts to create/update/delete `/sharedTrades/{tradeId}/timeline/{eventId}`, or owner/client attempts to attach a public `/timeline` event to a `isVip: true` trade -> `PERMISSION_DENIED`.
15. Regular user attempts to `get`, `list`, `create`, `update`, or `delete` `/scheduledCampaigns` or `/scheduledCampaigns/{id}/messages` -> `PERMISSION_DENIED`; owner attempts `javascript:` URL in `ctaUrl` -> `PERMISSION_DENIED`.
