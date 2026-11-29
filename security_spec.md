# Security Specification — Thư Quán Firestore Rules

## 1. Data Invariants
1. **Single-Owner Access Gate**: Only the authenticated, email-verified owner (`request.auth.token.email == 'zapstu204@gmail.com' && request.auth.token.email_verified == true`) may read or write any document under `/users/{userId}/...`, and strictly when `userId == request.auth.uid`.
2. **Identity Integrity**: Every document's `userId` field must match `request.auth.uid` on create and remain immutable on update.
3. **Strict Schema & No Shadow Fields**: Every collection validates exact required and allowed keys via `hasAll` and `hasOnly` on create, and uses action-based `affectedKeys().hasOnly(...)` on update.
4. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on both create and update.
5. **Path Variable Hardening**: Single-document operations validate `isValidId(userId)` and `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
6. **Secure List Queries**: Every `allow list` rule enforces `isOwnerAccount(userId) && resource.data.userId == request.auth.uid` without `get()`/`exists()`.

## 2. The Dirty Dozen Malicious Payloads
1. **Unauthenticated Read/Write**: Anonymous caller reads `/users/ownerUid/bookmarks/b1`.
2. **Non-Owner Google Account**: Authenticated user with `other@gmail.com` attempts read/create on `/users/otherUid/bookmarks/b1`.
3. **Unverified Email Spoof**: Caller with `email: 'zapstu204@gmail.com'` and `email_verified: false` attempts read/write.
4. **Cross-UID Spoofing**: Owner sets `userId: 'otherUid'` in bookmark payload under `/users/ownerUid/bookmarks/b1`.
5. **Shadow Field Injection (Create)**: Owner includes extra field `isAdmin: true` in bookmark create payload.
6. **Shadow Field Injection (Update)**: Owner updates bookmark with extra field `role: 'superuser'`.
7. **Immutable Field Tampering**: Owner attempts to modify `createdAt` or `mangaSlug` during bookmark update.
8. **Client-Forged Timestamp**: Owner supplies a backdated timestamp instead of `request.time` for `updatedAt`.
9. **Resource Poisoning (Oversized String)**: Owner writes a 5000-char string into `note` (max 300).
10. **Path ID Poisoning**: Owner attempts to create doc at `/users/ownerUid/bookmarks/bad$id!with*chars`.
11. **Value Type Poisoning**: Owner updates `pageIndex` with string `"five"` or negative number `-1`.
12. **Invalid Enum Injection**: Owner writes `theme: 'neon-cyber'` into `/users/ownerUid/preferences/reader`.
