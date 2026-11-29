'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, OWNER_EMAIL, testConnection } from '@/lib/firebase';
import {
  recordReadingProgress,
  removeBookmark,
  removeChapterRead,
  saveMirroredChapter,
  saveReaderPreferences,
  subscribeBookmarks,
  subscribeChapterReads,
  subscribeHistory,
  subscribeMirroredChapters,
  subscribePreferences,
  upsertBookmark,
} from '@/lib/firestore-service';
import {
  buildAppwritePublicUrl,
  DEFAULT_PREFERENCES,
  FEATURED_MANGA_SLUG,
  type BookmarkRecord,
  type ChapterReadRecord,
  type MangaInfo,
  type MirroredChapterRecord,
  type ReaderPreferences,
  type ReadingHistoryRecord,
  type ThemeMode,
} from '@/lib/types';
import appwriteManifestJson from '@/lib/appwrite-manifest.json';

interface BundledAppwriteManifest {
  endpoint: string;
  bucketId: string;
  projectId: string;
  mangas: Record<
    string,
    {
      coverFileId?: string;
      chapters?: Record<string, string[]>;
    }
  >;
}

const bundledManifest = appwriteManifestJson as BundledAppwriteManifest;

interface AppContextValue {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  signingIn: boolean;
  signInOwner: () => Promise<void>;
  signOutOwner: () => Promise<void>;
  mangaCache: Record<string, MangaInfo>;
  loadingSlugs: Record<string, boolean>;
  mangaErrors: Record<string, string | null>;
  loadManga: (slug: string, force?: boolean) => Promise<MangaInfo | null>;
  bookmarks: BookmarkRecord[];
  history: ReadingHistoryRecord[];
  chapterReads: ChapterReadRecord[];
  mirroredChapters: MirroredChapterRecord[];
  getChapterReadsForSlug: (slug: string) => Map<number, ChapterReadRecord>;
  getBookmarksForSlug: (slug: string) => Map<number, BookmarkRecord>;
  getMirroredCoverUrl: (slug: string) => string | null;
  getMirroredPageUrls: (slug: string, chapterNum: number) => string[] | null;
  getMirroredChaptersSet: (slug: string) => Set<number>;
  preferences: ReaderPreferences;
  updatePreferences: (patch: Partial<ReaderPreferences>) => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  saveBookmark: (params: {
    mangaSlug: string;
    mangaTitle: string;
    coverUrl: string;
    chapterNum: number;
    chapterName: string;
    chapterSlug: string;
    pageIndex: number;
    totalPages: number;
    note?: string;
  }) => Promise<void>;
  deleteBookmark: (bookmarkId: string) => Promise<void>;
  syncReadingProgress: (params: {
    mangaSlug: string;
    mangaTitle: string;
    coverUrl: string;
    chapterNum: number;
    chapterName: string;
    chapterSlug: string;
    pageIndex: number;
    totalPages: number;
  }) => Promise<void>;
  deleteHistoryEntry: (readId: string) => Promise<void>;
  recordMirroredManifest: (params: {
    mangaSlug: string;
    chapterNum: number;
    bucketId: string;
    projectId: string;
    endpoint: string;
    fileIds: string[];
  }) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function applyThemeClasses(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.remove('dark', 'theme-oled', 'theme-sepia');
  if (theme === 'dark') {
    root.classList.add('dark');
  } else if (theme === 'oled') {
    root.classList.add('dark', 'theme-oled');
  } else if (theme === 'sepia') {
    root.classList.add('theme-sepia');
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [mangaCache, setMangaCache] = useState<Record<string, MangaInfo>>({});
  const [loadingSlugs, setLoadingSlugs] = useState<Record<string, boolean>>({});
  const [mangaErrors, setMangaErrors] = useState<Record<string, string | null>>({});
  const inFlightRef = useRef<Partial<Record<string, Promise<MangaInfo | null>>>>({});

  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [history, setHistory] = useState<ReadingHistoryRecord[]>([]);
  const [chapterReads, setChapterReads] = useState<ChapterReadRecord[]>([]);
  const [mirroredChapters, setMirroredChapters] = useState<MirroredChapterRecord[]>([]);
  const [preferences, setPreferences] = useState<ReaderPreferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    applyThemeClasses(preferences.theme);
  }, [preferences.theme]);

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null);
        setBookmarks([]);
        setHistory([]);
        setChapterReads([]);
        setMirroredChapters([]);
        setAuthLoading(false);
        return;
      }

      const email = (firebaseUser.email ?? '').toLowerCase();
      if (email !== OWNER_EMAIL.toLowerCase() || !firebaseUser.emailVerified) {
        try {
          await signOut(auth);
        } catch {
          // ignore sign-out error
        }
        setUser(null);
        setBookmarks([]);
        setHistory([]);
        setChapterReads([]);
        setMirroredChapters([]);
        setAuthError(
          `Tài khoản ${firebaseUser.email || 'này'} không có quyền truy cập. Hiện tại hệ thống chỉ cho phép chủ sở hữu đăng nhập.`
        );
        setAuthLoading(false);
        return;
      }

      setAuthError(null);
      setUser(firebaseUser);
      setAuthLoading(false);
    });

    return () => unsub();
  }, []);

  const loadManga = useCallback(
    async (slug: string, force = false): Promise<MangaInfo | null> => {
      if (!force && mangaCache[slug]) {
        return mangaCache[slug];
      }
      const inFlight = inFlightRef.current[slug];
      if (!force && inFlight) {
        return inFlight;
      }

      setLoadingSlugs((prev) => ({ ...prev, [slug]: true }));
      setMangaErrors((prev) => ({ ...prev, [slug]: null }));

      const promise = fetch(`/api/manga/${encodeURIComponent(slug)}`)
        .then(async (res) => {
          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error || 'Không thể tải thông tin truyện.');
          }
          return (await res.json()) as MangaInfo;
        })
        .then((data) => {
          setMangaCache((prev) => ({ ...prev, [slug]: data }));
          setMangaErrors((prev) => ({ ...prev, [slug]: null }));
          setLoadingSlugs((prev) => ({ ...prev, [slug]: false }));
          delete inFlightRef.current[slug];
          return data;
        })
        .catch((err) => {
          setMangaErrors((prev) => ({
            ...prev,
            [slug]:
              err instanceof Error ? err.message : 'Không thể kết nối nguồn truyện.',
          }));
          setLoadingSlugs((prev) => ({ ...prev, [slug]: false }));
          delete inFlightRef.current[slug];
          return null;
        });

      inFlightRef.current[slug] = promise;
      return promise;
    },
    [mangaCache]
  );

  // Preload featured manga silently after verified owner sign-in
  useEffect(() => {
    if (!user || mangaCache[FEATURED_MANGA_SLUG]) return;
    let cancelled = false;
    fetch(`/api/manga/${FEATURED_MANGA_SLUG}`)
      .then((res) => (res.ok ? (res.json() as Promise<MangaInfo>) : null))
      .then((data) => {
        if (!cancelled && data) {
          setMangaCache((prev) => ({ ...prev, [FEATURED_MANGA_SLUG]: data }));
        }
      })
      .catch(() => {
        // silent preload
      });
    return () => {
      cancelled = true;
    };
  }, [user, mangaCache]);

  // Attach Firestore listeners strictly after verified owner sign-in
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    const unsubBookmarks = subscribeBookmarks(uid, setBookmarks);
    const unsubHistory = subscribeHistory(uid, setHistory);
    const unsubReads = subscribeChapterReads(uid, setChapterReads);
    const unsubMirrored = subscribeMirroredChapters(uid, setMirroredChapters);
    const unsubPrefs = subscribePreferences(uid, setPreferences);

    return () => {
      unsubBookmarks();
      unsubHistory();
      unsubReads();
      unsubMirrored();
      unsubPrefs();
    };
  }, [user]);

  const signInOwner = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const email = (cred.user.email ?? '').toLowerCase();
      if (email !== OWNER_EMAIL.toLowerCase() || !cred.user.emailVerified) {
        await signOut(auth);
        setAuthError(
          `Tài khoản ${cred.user.email || 'này'} không nằm trong danh sách được phép. Vui lòng dùng đúng tài khoản chủ sở hữu.`
        );
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else {
        setAuthError('Đăng nhập không thành công. Vui lòng thử lại.');
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutOwner = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setMangaCache({});
  }, []);

  const updatePreferences = useCallback(
    async (patch: Partial<ReaderPreferences>) => {
      const next: ReaderPreferences = { ...preferences, ...patch };
      setPreferences(next);
      if (user) {
        await saveReaderPreferences(user.uid, next);
      }
    },
    [preferences, user]
  );

  const setTheme = useCallback(
    async (theme: ThemeMode) => {
      await updatePreferences({ theme });
    },
    [updatePreferences]
  );

  const saveBookmark = useCallback(
    async (params: {
      mangaSlug: string;
      mangaTitle: string;
      coverUrl: string;
      chapterNum: number;
      chapterName: string;
      chapterSlug: string;
      pageIndex: number;
      totalPages: number;
      note?: string;
    }) => {
      if (!user) return;
      await upsertBookmark(user.uid, {
        ...params,
        note: params.note ?? '',
      });
    },
    [user]
  );

  const deleteBookmark = useCallback(
    async (bookmarkId: string) => {
      if (!user) return;
      await removeBookmark(user.uid, bookmarkId);
    },
    [user]
  );

  const syncReadingProgress = useCallback(
    async (params: {
      mangaSlug: string;
      mangaTitle: string;
      coverUrl: string;
      chapterNum: number;
      chapterName: string;
      chapterSlug: string;
      pageIndex: number;
      totalPages: number;
    }) => {
      if (!user) return;
      await recordReadingProgress(user.uid, params);
    },
    [user]
  );

  const deleteHistoryEntry = useCallback(
    async (readId: string) => {
      if (!user) return;
      await removeChapterRead(user.uid, readId);
    },
    [user]
  );

  const recordMirroredManifest = useCallback(
    async (params: {
      mangaSlug: string;
      chapterNum: number;
      bucketId: string;
      projectId: string;
      endpoint: string;
      fileIds: string[];
    }) => {
      if (!user) return;
      await saveMirroredChapter(user.uid, params);
    },
    [user]
  );

  const mirroredLookup = useMemo(() => {
    const map = new Map<string, MirroredChapterRecord>();
    for (const m of mirroredChapters) {
      map.set(`${m.mangaSlug}::${m.chapterNum}`, m);
    }
    return map;
  }, [mirroredChapters]);

  const getChapterReadsForSlug = useCallback(
    (slug: string) => {
      const map = new Map<number, ChapterReadRecord>();
      for (const r of chapterReads) {
        if (r.mangaSlug === slug) map.set(r.chapterNum, r);
      }
      return map;
    },
    [chapterReads]
  );

  const getBookmarksForSlug = useCallback(
    (slug: string) => {
      const map = new Map<number, BookmarkRecord>();
      for (const b of bookmarks) {
        if (b.mangaSlug === slug) map.set(b.chapterNum, b);
      }
      return map;
    },
    [bookmarks]
  );

  const getMirroredCoverUrl = useCallback(
    (slug: string): string | null => {
      const rec = mirroredLookup.get(`${slug}::-1`);
      if (rec && rec.fileIds.length > 0) {
        return buildAppwritePublicUrl(
          rec.endpoint,
          rec.bucketId,
          rec.fileIds[0],
          rec.projectId
        );
      }
      const bundledCoverId = bundledManifest.mangas?.[slug]?.coverFileId;
      if (bundledCoverId && bundledManifest.projectId && bundledManifest.bucketId) {
        return buildAppwritePublicUrl(
          bundledManifest.endpoint,
          bundledManifest.bucketId,
          bundledCoverId,
          bundledManifest.projectId
        );
      }
      return null;
    },
    [mirroredLookup]
  );

  const getMirroredPageUrls = useCallback(
    (slug: string, chapterNum: number): string[] | null => {
      const rec = mirroredLookup.get(`${slug}::${chapterNum}`);
      if (rec && rec.fileIds.length > 0) {
        return rec.fileIds.map((fileId) =>
          buildAppwritePublicUrl(rec.endpoint, rec.bucketId, fileId, rec.projectId)
        );
      }
      const bundledIds =
        bundledManifest.mangas?.[slug]?.chapters?.[String(chapterNum)];
      if (
        Array.isArray(bundledIds) &&
        bundledIds.length > 0 &&
        bundledManifest.projectId &&
        bundledManifest.bucketId
      ) {
        return bundledIds.map((fileId) =>
          buildAppwritePublicUrl(
            bundledManifest.endpoint,
            bundledManifest.bucketId,
            fileId,
            bundledManifest.projectId
          )
        );
      }
      return null;
    },
    [mirroredLookup]
  );

  const getMirroredChaptersSet = useCallback(
    (slug: string): Set<number> => {
      const set = new Set<number>();
      for (const m of mirroredChapters) {
        if (m.mangaSlug === slug && m.chapterNum >= 0) {
          set.add(m.chapterNum);
        }
      }
      const bundledChapters = bundledManifest.mangas?.[slug]?.chapters;
      if (bundledChapters && bundledManifest.projectId) {
        for (const [chKey, ids] of Object.entries(bundledChapters)) {
          if (Array.isArray(ids) && ids.length > 0) {
            const num = Number(chKey);
            if (Number.isFinite(num) && num >= 0) set.add(num);
          }
        }
      }
      return set;
    },
    [mirroredChapters]
  );

  const dimmerOpacity = Math.max(0, Math.min(0.6, (100 - preferences.brightness) / 100));

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      authError,
      signingIn,
      signInOwner,
      signOutOwner,
      mangaCache,
      loadingSlugs,
      mangaErrors,
      loadManga,
      bookmarks,
      history,
      chapterReads,
      mirroredChapters,
      getChapterReadsForSlug,
      getBookmarksForSlug,
      getMirroredCoverUrl,
      getMirroredPageUrls,
      getMirroredChaptersSet,
      preferences,
      updatePreferences,
      setTheme,
      saveBookmark,
      deleteBookmark,
      syncReadingProgress,
      deleteHistoryEntry,
      recordMirroredManifest,
    }),
    [
      user,
      authLoading,
      authError,
      signingIn,
      signInOwner,
      signOutOwner,
      mangaCache,
      loadingSlugs,
      mangaErrors,
      loadManga,
      bookmarks,
      history,
      chapterReads,
      mirroredChapters,
      getChapterReadsForSlug,
      getBookmarksForSlug,
      getMirroredCoverUrl,
      getMirroredPageUrls,
      getMirroredChaptersSet,
      preferences,
      updatePreferences,
      setTheme,
      saveBookmark,
      deleteBookmark,
      syncReadingProgress,
      deleteHistoryEntry,
      recordMirroredManifest,
    ]
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      {dimmerOpacity > 0.01 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[90] bg-[#090705] transition-opacity duration-150"
          style={{ opacity: dimmerOpacity }}
        />
      )}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
