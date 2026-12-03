# Sanvix PDF — Firestore Security Specification (Phase 0)

## Data Invariants
1. **Owner-Only Profile Access**: A `users/{userId}` document may only be read (`get`), created, or updated by the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **No Privilege Escalation / Shadow Fields**: Users cannot include `role`, `isAdmin`, or any unapproved key in `users/{userId}` or analytics documents (`keys().hasOnly([...])`).
3. **Immutable Identity & Creation Timestamp**: On `users/{userId}` update, `uid` and `createdAt` remain equal to `existing().uid` and `existing().createdAt`.
4. **Server Timestamp Enforcement**: `createdAt`, `lastLoginAt`, and `updatedAt` must equal `request.time`.
5. **No PII Listing**: `allow list` on `/users/{userId}` and `/daily_user_presence/{presenceId}` is unconditionally `false`.
6. **Admin-Only Aggregated Analytics Reads**: Reads (`get` and `list`) on `/analytics_summary/{summaryId}`, `/analytics_daily/{dateKey}`, and `/analytics_daily_tools/{dailyToolId}` are strictly restricted to verified authorized administrator email addresses (`request.auth.token.email_verified == true` and lowercase email in the authorized admin allowlist). Ordinary users and unauthenticated requests are denied.
7. **Privacy-Safe Bounded Integer Increments**: Verified users may only increment top-level integer counters in `analytics_summary`, `analytics_daily`, and `analytics_daily_tools` by `+0` or `+1` per write. `toolId` is strictly validated against the 40 registered `ToolId`s, and `totalUsers` / `uniqueUsers` increments require atomic creation (`existsAfter`) of `/users/{uid}` or `/daily_user_presence/{dateKey}_{uid}`. No filenames, file contents, or user emails are ever stored in analytics collections.

## Dirty Dozen Adversarial Payloads (All Must Fail)
1. Unauthenticated read of `/users/user1` (`request.auth == null`) -> DENIED.
2. Unverified email create on `/users/user1` (`email_verified == false`) -> DENIED.
3. Cross-user PII read (`uid: 'user2'` reading `/users/user1`) -> DENIED.
4. Collection-wide PII scrape (`list` on `/users` or `/daily_user_presence`) -> DENIED.
5. Ordinary signed-in user reading or listing `/analytics_summary/global`, `/analytics_daily/2026-11-29`, or `/analytics_daily_tools/2026-11-29__split-pdf` -> DENIED.
6. Email spoofing read on `/analytics_summary/global` (`email == 'sanwalmalik2006@gmail.com'` with `email_verified == false`) -> DENIED.
7. Inflating `totalToolRuns`, `totalUsers`, or `totalRuns` by `+100` in one write -> DENIED.
8. Incrementing `totalUsers` without atomically creating `/users/{uid}` (`!exists` -> `existsAfter`) -> DENIED.
9. Injecting a shadow/PII key (e.g., `userEmail: 'victim@gmail.com'`, `filename: 'secret.pdf'`) or invalid `toolId` into analytics collections -> DENIED.
10. Creating `/daily_user_presence/2026-11-29_victimUid` while authenticated as `attackerUid` -> DENIED.
11. Client-forged timestamps (`updatedAt !== request.time` or `createdAt !== request.time`) -> DENIED.
12. Deleting `/users/{userId}`, `/analytics_summary/global`, `/analytics_daily/{dateKey}`, `/analytics_daily_tools/{dailyToolId}`, or writing `/test/connection` -> DENIED.
