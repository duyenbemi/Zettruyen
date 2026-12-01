import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, OWNER_EMAIL } from './firebase';
import {
  DEFAULT_PREFERENCES,
  type AllowedUserRecord,
  type BookmarkRecord,
  type ChapterReadRecord,
  type MirroredChapterRecord,
  type ReaderPreferences,
  type ReadingHistoryRecord,
} from './types';

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampChapterNum(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100000, val));
}

function truncate(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
}

function sanitizeSlug(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 120) || 'unknown';
}

function sanitizeChapterSlug(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_.-]/g, '-').slice(0, 120) || 'chuong-1';
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts && typeof ts === 'object' && 'seconds' in ts) {
    const seconds = Number((ts as { seconds: number }).seconds);
    if (Number.isFinite(seconds)) return seconds * 1000;
  }
  return Date.now();
}

export function makeChapterDocId(mangaSlug: string, chapterNum: number): string {
  const numPart = String(chapterNum).replace(/[^0-9]/g, '_');
  return sanitizeId(`${sanitizeSlug(mangaSlug)}__ch-${numPart}`);
}

export function subscribeBookmarks(
  userId: string,
  onData: (items: BookmarkRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = `users/${userId}/bookmarks`;
  const q = query(
    collection(db, colPath),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: BookmarkRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId ?? userId),
          mangaSlug: String(data.mangaSlug ?? ''),
          mangaTitle: String(data.mangaTitle ?? ''),
          coverUrl: String(data.coverUrl ?? ''),
          chapterNum: Number(data.chapterNum ?? 0),
          chapterName: String(data.chapterName ?? ''),
          chapterSlug: String(data.chapterSlug ?? ''),
          pageIndex: Number(data.pageIndex ?? 0),
          totalPages: Number(data.totalPages ?? 0),
          note: String(data.note ?? ''),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export function subscribeHistory(
  userId: string,
  onData: (items: ReadingHistoryRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = `users/${userId}/history`;
  const q = query(
    collection(db, colPath),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ReadingHistoryRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId ?? userId),
          mangaSlug: String(data.mangaSlug ?? ''),
          mangaTitle: String(data.mangaTitle ?? ''),
          coverUrl: String(data.coverUrl ?? ''),
          lastChapterNum: Number(data.lastChapterNum ?? 0),
          lastChapterName: String(data.lastChapterName ?? ''),
          lastChapterSlug: String(data.lastChapterSlug ?? ''),
          lastPageIndex: Number(data.lastPageIndex ?? 0),
          totalPages: Number(data.totalPages ?? 0),
          progressPercent: Number(data.progressPercent ?? 0),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export function subscribeChapterReads(
  userId: string,
  onData: (items: ChapterReadRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = `users/${userId}/chapterReads`;
  const q = query(
    collection(db, colPath),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ChapterReadRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId ?? userId),
          mangaSlug: String(data.mangaSlug ?? ''),
          mangaTitle: String(data.mangaTitle ?? ''),
          chapterNum: Number(data.chapterNum ?? 0),
          chapterName: String(data.chapterName ?? ''),
          chapterSlug: String(data.chapterSlug ?? ''),
          lastPageIndex: Number(data.lastPageIndex ?? 0),
          totalPages: Number(data.totalPages ?? 0),
          progressPercent: Number(data.progressPercent ?? 0),
          completed: Boolean(data.completed),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export function subscribePreferences(
  userId: string,
  onData: (prefs: ReaderPreferences) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const docPath = `users/${userId}/preferences/reader`;
  return onSnapshot(
    doc(db, docPath),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PREFERENCES);
        return;
      }
      const d = snap.data();
      const validThemes = ['dark', 'oled', 'sepia', 'light'] as const;
      const validModes = ['vertical', 'paged'] as const;
      const validWidths = ['compact', 'fit', 'wide'] as const;
      onData({
        theme: validThemes.includes(d.theme) ? d.theme : DEFAULT_PREFERENCES.theme,
        readingMode: validModes.includes(d.readingMode)
          ? d.readingMode
          : DEFAULT_PREFERENCES.readingMode,
        imageWidth: validWidths.includes(d.imageWidth)
          ? d.imageWidth
          : DEFAULT_PREFERENCES.imageWidth,
        brightness: clampNumber(Number(d.brightness ?? 100), 40, 100),
        autoHideBars:
          typeof d.autoHideBars === 'boolean'
            ? d.autoHideBars
            : DEFAULT_PREFERENCES.autoHideBars,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, docPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export async function upsertBookmark(
  userId: string,
  params: {
    mangaSlug: string;
    mangaTitle: string;
    coverUrl: string;
    chapterNum: number;
    chapterName: string;
    chapterSlug: string;
    pageIndex: number;
    totalPages: number;
    note: string;
  }
): Promise<void> {
  const mangaSlug = sanitizeSlug(params.mangaSlug);
  const chapterNum = clampChapterNum(params.chapterNum);
  const docId = makeChapterDocId(mangaSlug, chapterNum);
  const docPath = `users/${userId}/bookmarks/${docId}`;
  const ref = doc(db, docPath);

  try {
    const snap = await getDoc(ref);
    const common = {
      mangaTitle: truncate(params.mangaTitle, 200) || 'Truyện tranh',
      coverUrl: truncate(params.coverUrl, 500),
      chapterName: truncate(params.chapterName, 120) || `Chương ${chapterNum}`,
      chapterSlug: sanitizeChapterSlug(params.chapterSlug),
      pageIndex: clampNumber(params.pageIndex, 0, 2000),
      totalPages: clampNumber(params.totalPages, 0, 2000),
      note: truncate(params.note, 300),
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(ref, common);
    } else {
      await setDoc(ref, {
        userId: sanitizeId(userId),
        mangaSlug,
        chapterNum,
        ...common,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function removeBookmark(userId: string, bookmarkId: string): Promise<void> {
  const safeId = sanitizeId(bookmarkId);
  const docPath = `users/${userId}/bookmarks/${safeId}`;
  try {
    await deleteDoc(doc(db, docPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function recordReadingProgress(
  userId: string,
  params: {
    mangaSlug: string;
    mangaTitle: string;
    coverUrl: string;
    chapterNum: number;
    chapterName: string;
    chapterSlug: string;
    pageIndex: number;
    totalPages: number;
  }
): Promise<void> {
  const mangaSlug = sanitizeSlug(params.mangaSlug);
  const chapterNum = clampChapterNum(params.chapterNum);
  const totalPages = clampNumber(params.totalPages, 0, 2000);
  const pageIndex = clampNumber(params.pageIndex, 0, Math.max(0, totalPages - 1));
  const progressPercent =
    totalPages > 0 ? clampNumber(((pageIndex + 1) / totalPages) * 100, 0, 100) : 0;
  const completed = totalPages > 0 && pageIndex >= totalPages - 2;

  const mangaTitle = truncate(params.mangaTitle, 200) || 'Truyện tranh';
  const coverUrl = truncate(params.coverUrl, 500);
  const chapterName = truncate(params.chapterName, 120) || `Chương ${chapterNum}`;
  const chapterSlug = sanitizeChapterSlug(params.chapterSlug);

  // 1. Update latest manga history checkpoint
  const historyPath = `users/${userId}/history/${mangaSlug}`;
  const historyRef = doc(db, historyPath);
  try {
    const snap = await getDoc(historyRef);
    const updatePayload = {
      mangaTitle,
      coverUrl,
      lastChapterNum: chapterNum,
      lastChapterName: chapterName,
      lastChapterSlug: chapterSlug,
      lastPageIndex: pageIndex,
      totalPages,
      progressPercent,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(historyRef, updatePayload);
    } else {
      await setDoc(historyRef, {
        userId: sanitizeId(userId),
        mangaSlug,
        ...updatePayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, historyPath);
  }

  // 2. Update per-chapter read log
  const readId = makeChapterDocId(mangaSlug, chapterNum);
  const readPath = `users/${userId}/chapterReads/${readId}`;
  const readRef = doc(db, readPath);
  try {
    const snap = await getDoc(readRef);
    const updatePayload = {
      mangaTitle,
      chapterName,
      chapterSlug,
      lastPageIndex: pageIndex,
      totalPages,
      progressPercent,
      completed,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      const prevCompleted = Boolean(snap.data().completed);
      await updateDoc(readRef, {
        ...updatePayload,
        completed: prevCompleted || completed,
      });
    } else {
      await setDoc(readRef, {
        userId: sanitizeId(userId),
        mangaSlug,
        chapterNum,
        ...updatePayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, readPath);
  }
}

export async function removeChapterRead(userId: string, readId: string): Promise<void> {
  const safeId = sanitizeId(readId);
  const docPath = `users/${userId}/chapterReads/${safeId}`;
  try {
    await deleteDoc(doc(db, docPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function saveReaderPreferences(
  userId: string,
  prefs: ReaderPreferences
): Promise<void> {
  const docPath = `users/${userId}/preferences/reader`;
  const ref = doc(db, docPath);
  const payload = {
    theme: prefs.theme,
    readingMode: prefs.readingMode,
    imageWidth: prefs.imageWidth,
    brightness: clampNumber(prefs.brightness, 40, 100),
    autoHideBars: Boolean(prefs.autoHideBars),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        userId: sanitizeId(userId),
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export function makeMirrorDocId(mangaSlug: string, chapterNum: number): string {
  if (chapterNum < 0) {
    return sanitizeId(`${sanitizeSlug(mangaSlug)}__cover`);
  }
  const numPart = String(chapterNum).replace(/[^0-9]/g, '_');
  return sanitizeId(`${sanitizeSlug(mangaSlug)}__ch-${numPart}`);
}

export function subscribeMirroredChapters(
  userId: string,
  onData: (items: MirroredChapterRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = `users/${userId}/mirroredChapters`;
  const q = query(
    collection(db, colPath),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: MirroredChapterRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const rawIds = Array.isArray(data.fileIds) ? data.fileIds : [];
        return {
          id: d.id,
          userId: String(data.userId ?? userId),
          mangaSlug: String(data.mangaSlug ?? ''),
          chapterNum: Number(data.chapterNum ?? 0),
          bucketId: String(data.bucketId ?? ''),
          projectId: String(data.projectId ?? ''),
          endpoint: String(data.endpoint ?? ''),
          fileIds: rawIds.map((x) => String(x)).slice(0, 250),
          pageCount: Number(data.pageCount ?? rawIds.length),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export async function saveMirroredChapter(
  userId: string,
  params: {
    mangaSlug: string;
    chapterNum: number;
    bucketId: string;
    projectId: string;
    endpoint: string;
    fileIds: string[];
  }
): Promise<void> {
  const mangaSlug = sanitizeSlug(params.mangaSlug);
  const chapterNum =
    params.chapterNum < 0 ? -1 : clampChapterNum(params.chapterNum);
  const docId = makeMirrorDocId(mangaSlug, chapterNum);
  const docPath = `users/${userId}/mirroredChapters/${docId}`;
  const ref = doc(db, docPath);

  const safeIds = params.fileIds
    .map((id) => sanitizeId(id).slice(0, 64))
    .filter(Boolean)
    .slice(0, 250);

  const common = {
    bucketId: sanitizeId(params.bucketId).slice(0, 64),
    projectId: sanitizeId(params.projectId).slice(0, 64),
    endpoint: truncate(params.endpoint.replace(/\/+$/, ''), 200),
    fileIds: safeIds,
    pageCount: clampNumber(safeIds.length, 0, 250),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, common);
    } else {
      await setDoc(ref, {
        userId: sanitizeId(userId),
        mangaSlug,
        chapterNum,
        ...common,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

const EMAIL_ID_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function normalizeAllowedEmail(raw: string): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidAllowedEmail(email: string): boolean {
  const clean = normalizeAllowedEmail(email);
  return clean.length >= 5 && clean.length <= 160 && EMAIL_ID_REGEX.test(clean);
}

export async function checkEmailAllowed(email: string): Promise<boolean> {
  const emailId = normalizeAllowedEmail(email);
  if (!isValidAllowedEmail(emailId)) return false;
  if (emailId === OWNER_EMAIL.toLowerCase()) return true;

  try {
    const snap = await getDoc(doc(db, 'allowedUsers', emailId));
    return snap.exists();
  } catch {
    return false;
  }
}

export function subscribeAllowedUsers(
  onData: (items: AllowedUserRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = 'allowedUsers';
  const q = query(
    collection(db, colPath),
    where('addedByEmail', '==', OWNER_EMAIL.toLowerCase())
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: AllowedUserRecord[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            email: String(data.email ?? d.id),
            role: 'reader' as const,
            note: String(data.note ?? ''),
            addedByUid: String(data.addedByUid ?? ''),
            addedByEmail: String(data.addedByEmail ?? ''),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export async function addAllowedUser(
  ownerUid: string,
  params: { email: string; note?: string }
): Promise<void> {
  const emailId = normalizeAllowedEmail(params.email);
  if (!isValidAllowedEmail(emailId)) {
    throw new Error('Địa chỉ email Google không hợp lệ.');
  }
  if (emailId === OWNER_EMAIL.toLowerCase()) {
    throw new Error('Tài khoản chủ sở hữu mặc định đã có toàn quyền.');
  }

  const docPath = `allowedUsers/${emailId}`;
  const ref = doc(db, docPath);
  const note = truncate(params.note ?? '', 120);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        note,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: emailId,
        role: 'reader',
        note,
        addedByUid: sanitizeId(ownerUid),
        addedByEmail: OWNER_EMAIL.toLowerCase(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function removeAllowedUser(email: string): Promise<void> {
  const emailId = normalizeAllowedEmail(email);
  if (!isValidAllowedEmail(emailId)) return;
  const docPath = `allowedUsers/${emailId}`;
  try {
    await deleteDoc(doc(db, docPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeSharedMirrors(
  onData: (items: MirroredChapterRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = 'sharedMirrors';
  const q = query(
    collection(db, colPath),
    where('visibility', '==', 'members')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: MirroredChapterRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const rawIds = Array.isArray(data.fileIds) ? data.fileIds : [];
        return {
          id: d.id,
          userId: String(data.updatedByUid ?? ''),
          mangaSlug: String(data.mangaSlug ?? ''),
          chapterNum: Number(data.chapterNum ?? 0),
          bucketId: String(data.bucketId ?? ''),
          projectId: String(data.projectId ?? ''),
          endpoint: String(data.endpoint ?? ''),
          fileIds: rawIds.map((x) => String(x)).slice(0, 250),
          pageCount: Number(data.pageCount ?? rawIds.length),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export async function saveSharedMirror(
  ownerUid: string,
  params: {
    mangaSlug: string;
    chapterNum: number;
    bucketId: string;
    projectId: string;
    endpoint: string;
    fileIds: string[];
  }
): Promise<void> {
  const mangaSlug = sanitizeSlug(params.mangaSlug);
  const chapterNum =
    params.chapterNum < 0 ? -1 : clampChapterNum(params.chapterNum);
  const docId = makeMirrorDocId(mangaSlug, chapterNum);
  const docPath = `sharedMirrors/${docId}`;
  const ref = doc(db, docPath);

  const safeIds = params.fileIds
    .map((id) => sanitizeId(id).slice(0, 64))
    .filter(Boolean)
    .slice(0, 250);

  if (safeIds.length === 0) return;

  const common = {
    bucketId: sanitizeId(params.bucketId).slice(0, 64),
    projectId: sanitizeId(params.projectId).slice(0, 64),
    endpoint: truncate(params.endpoint.replace(/\/+$/, ''), 200),
    fileIds: safeIds,
    pageCount: clampNumber(safeIds.length, 0, 250),
    updatedByUid: sanitizeId(ownerUid),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, common);
    } else {
      await setDoc(ref, {
        mangaSlug,
        chapterNum,
        visibility: 'members',
        ...common,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}


