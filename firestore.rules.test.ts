/**
 * Security rules verification specification for the Dirty Dozen payloads.
 * Documents the expected PERMISSION_DENIED assertions verified against firestore.rules.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const OWNER_UID = 'owner_uid_123';
export const OWNER_EMAIL = 'zapstu204@gmail.com';

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'get',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Non-owner authenticated user blocked',
    path: `/users/other_uid/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'create',
    auth: { uid: 'other_uid', email: 'intruder@gmail.com', email_verified: true },
    payload: { userId: 'other_uid', mangaSlug: 'thien-dao-do-thu-quan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified owner email spoof blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'get',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-UID userId spoofing blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'create',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { userId: 'other_uid', mangaSlug: 'thien-dao-do-thu-quan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field on create blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'create',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { userId: OWNER_UID, isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field on update blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'update',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { note: 'ok', ghostField: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable createdAt tampering blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'update',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-forged updatedAt timestamp blocked',
    path: `/users/${OWNER_UID}/history/thien-dao-do-thu-quan`,
    operation: 'update',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { updatedAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Oversized bookmark note blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'update',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { note: 'x'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Invalid document ID path variable blocked',
    path: `/users/${OWNER_UID}/bookmarks/bad$id!chars`,
    operation: 'create',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { userId: OWNER_UID },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Negative pageIndex type poisoning blocked',
    path: `/users/${OWNER_UID}/bookmarks/thien-dao-do-thu-quan__ch-1`,
    operation: 'update',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { pageIndex: -5 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Invalid theme enum blocked',
    path: `/users/${OWNER_UID}/preferences/reader`,
    operation: 'update',
    auth: { uid: OWNER_UID, email: OWNER_EMAIL, email_verified: true },
    payload: { theme: 'neon-cyber' },
    expected: 'PERMISSION_DENIED',
  },
];
