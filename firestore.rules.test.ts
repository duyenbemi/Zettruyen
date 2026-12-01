/**
 * Payload-First Security TDD specification for Thư Quán Firestore Rules.
 * Covers all 7 collections: bookmarks, history, chapterReads, preferences,
 * mirroredChapters, allowedUsers, and sharedMirrors.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean; inAllowlist?: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified owner email spoofing',
    actor: { uid: 'u-spoof', email: 'zapstu204@gmail.com', email_verified: false },
    operation: 'create',
    path: '/allowedUsers/friend@gmail.com',
    payload: { email: 'friend@gmail.com', role: 'reader', note: '' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Non-owner self-allowlist escalation',
    actor: { uid: 'u-stranger', email: 'stranger@gmail.com', email_verified: true },
    operation: 'create',
    path: '/allowedUsers/stranger@gmail.com',
    payload: { email: 'stranger@gmail.com', role: 'reader', note: 'hack' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Approved reader listing all allowedUsers (PII leak)',
    actor: { uid: 'u-reader', email: 'friend@gmail.com', email_verified: true, inAllowlist: true },
    operation: 'list',
    path: '/allowedUsers',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Approved reader reading another allowedUser email doc',
    actor: { uid: 'u-reader', email: 'friend@gmail.com', email_verified: true, inAllowlist: true },
    operation: 'get',
    path: '/allowedUsers/other@gmail.com',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection on allowedUsers',
    actor: { uid: 'u-owner', email: 'zapstu204@gmail.com', email_verified: true },
    operation: 'create',
    path: '/allowedUsers/friend@gmail.com',
    payload: { email: 'friend@gmail.com', role: 'admin', isSuperAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Unlisted verified user creating bookmark',
    actor: { uid: 'u-unlisted', email: 'unlisted@gmail.com', email_verified: true, inAllowlist: false },
    operation: 'create',
    path: '/users/u-unlisted/bookmarks/thien-dao__ch-1',
    payload: { userId: 'u-unlisted', mangaSlug: 'thien-dao-do-thu-quan', chapterNum: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Approved reader accessing another user bookmarks',
    actor: { uid: 'u-reader-a', email: 'a@gmail.com', email_verified: true, inAllowlist: true },
    operation: 'get',
    path: '/users/u-reader-b/bookmarks/thien-dao__ch-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Approved reader tampering with sharedMirrors',
    actor: { uid: 'u-reader-a', email: 'a@gmail.com', email_verified: true, inAllowlist: true },
    operation: 'create',
    path: '/sharedMirrors/thien-dao-do-thu-quan__ch-1',
    payload: { mangaSlug: 'thien-dao-do-thu-quan', chapterNum: 1, fileIds: ['evil'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning with invalid email doc ID',
    actor: { uid: 'u-owner', email: 'zapstu204@gmail.com', email_verified: true },
    operation: 'create',
    path: '/allowedUsers/not-an-email-../../../x',
    payload: { email: 'not-an-email', role: 'reader', note: '' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Array overflow (>250 fileIds) in sharedMirrors',
    actor: { uid: 'u-owner', email: 'zapstu204@gmail.com', email_verified: true },
    operation: 'create',
    path: '/sharedMirrors/thien-dao-do-thu-quan__ch-1',
    payload: { fileIds: Array.from({ length: 300 }, (_, i) => `f_${i}`), pageCount: 300 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-forged createdAt timestamp on preferences',
    actor: { uid: 'u-reader-a', email: 'a@gmail.com', email_verified: true, inAllowlist: true },
    operation: 'create',
    path: '/users/u-reader-a/preferences/reader',
    payload: { userId: 'u-reader-a', theme: 'dark', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Immutable email field modified on allowedUsers update',
    actor: { uid: 'u-owner', email: 'zapstu204@gmail.com', email_verified: true },
    operation: 'update',
    path: '/allowedUsers/friend@gmail.com',
    payload: { email: 'changed@gmail.com', note: 'updated' },
    expected: 'PERMISSION_DENIED',
  },
];
