# Security Specification — Thư Quán (Multi-User Allowlist + Shared Mirrors)

## Data Invariants
1. **Owner Supremacy (Tier 1 Admin)**: Only the verified owner (`zapstu204@gmail.com` with `email_verified == true`) can manage `/allowedUsers/{emailId}`, `/users/{ownerUid}/mirroredChapters/{mirrorId}`, and `/sharedMirrors/{mirrorId}`.
2. **Allowlist Gate (Tier 2 Reader)**: Non-owner accounts can access `/users/{userId}/bookmarks`, `history`, `chapterReads`, and `preferences` ONLY when their verified lowercase email exists in `/allowedUsers/{email}` AND `request.auth.uid == userId`. Revoking an email from `/allowedUsers` immediately blocks all single-doc reads and writes.
3. **PII Isolation on `/allowedUsers/{emailId}`**: A non-owner verified user may ONLY `get` their own document (`request.auth.token.email.lower() == emailId`). Listing `/allowedUsers` is strictly restricted to the owner (`isAdmin()`).
4. **No Cross-User Access**: Users can never read, list, create, update, or delete another user's `bookmarks`, `history`, `chapterReads`, or `preferences`.
5. **Strict Schema & Server Timestamps**: Every document write validates exact required + allowed keys (`hasAll` + `hasOnly`), field types, string/array length limits, immutable fields (`userId`, `createdAt`, `email`, `addedByUid`), and `request.time` server timestamps.
6. **Zero `get()`/`exists()` inside `allow list`**: Every `allow list` rule validates `resource.data` directly to prevent O(n) read-cost amplification.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: `{ email: "zapstu204@gmail.com", email_verified: false }` trying to read/write `/allowedUsers/a@b.com`.
2. **Self-Allowlist Escalation**: Non-owner verified user trying to `create` `/allowedUsers/self@gmail.com` with `{ role: "reader" }`.
3. **Allowlist PII Scraping (`list`)**: Approved reader trying to `list` `/allowedUsers`.
4. **Allowlist PII Cross-Read (`get`)**: Approved reader `a@gmail.com` trying to `get` `/allowedUsers/b@gmail.com`.
5. **Role Escalation Shadow Field**: Admin or reader trying to write `{ role: "admin" }` or `{ isAdmin: true }` into `/allowedUsers/{email}`.
6. **Revoked Reader Write**: Unlisted verified user trying to `create` `/users/{theirUid}/bookmarks/b1`.
7. **Cross-User Bookmark Access**: Approved reader A trying to `get`/`list`/`update` `/users/{readerB}/bookmarks/b1`.
8. **Shared Mirror Tampering by Reader**: Approved reader trying to `create`/`update`/`delete` `/sharedMirrors/thien-dao__ch-1`.
9. **ID Poisoning**: 200-char or invalid-char document ID in `/allowedUsers/{badId}` or `/sharedMirrors/{badId}`.
10. **Array Overflow**: `fileIds` with > 250 items or non-string first element in `/sharedMirrors/{mirrorId}`.
11. **Timestamp Forgery**: Client-supplied `createdAt` or `updatedAt` not equal to `request.time`.
12. **Immutable Field Tampering**: Updating `email` or `addedByUid` on `/allowedUsers/{emailId}` or `mangaSlug` on `/sharedMirrors/{mirrorId}`.
