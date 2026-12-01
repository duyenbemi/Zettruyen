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
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '@/firebase-applet-config.json';
import { auth, googleProvider, OWNER_EMAIL, testConnection } from '@/lib/firebase';
import {
  addAllowedUser,
  checkEmailAllowed,
  recordReadingProgress,
  removeAllowedUser,
  removeBookmark,
  removeChapterRead,
  saveMirroredChapter,
  saveReaderPreferences,
  saveSharedMirror,
  subscribeAllowedUsers,
  subscribeBookmarks,
  subscribeChapterReads,
  subscribeHistory,
  subscribeMirroredChapters,
  subscribePreferences,
  subscribeSharedMirrors,
  upsertBookmark,
} from '@/lib/firestore-service';
import {
  buildAppwritePublicUrl,
  DEFAULT_PREFERENCES,
  FEATURED_MANGA_SLUG,
  type AllowedUserRecord,
  type AppwriteManifestSnapshot,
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
  updatedAt?: string;
  mangas: Record<
    string,
    {
      coverFileId?: string;
      chapters?: Record<string, string[]>;
    }
  >;
}

const bundledManifest = appwriteManifestJson as BundledAppwriteManifest;

export interface AuthErrorDetail {
  message: string;
  code?: string;
  unauthorizedDomain?: string;
  consoleUrl?: string;
  canTryRedirect?: boolean;
}

interface AppContextValue {
  user: User | null;
  isOwner: boolean;
  authLoading: boolean;
  authError: string | null;
  authErrorDetail: AuthErrorDetail | null;
  signingIn: boolean;
  signInOwner: () => Promise<void>;
  signInOwnerRedirect: () => Promise<void>;
  signOutOwner: () => Promise<void>;
  mangaCache: Record<string, MangaInfo>;
  loadingSlugs: Record<string, boolean>;
  mangaErrors: Record<string, string | null>;
  loadManga: (slug: string, force?: boolean) => Promise<MangaInfo | null>;
  bookmarks: BookmarkRecord[];
  history: ReadingHistoryRecord[];
  chapterReads: ChapterReadRecord[];
  mirroredChapters: MirroredChapterRecord[];
  sharedMirrors: MirroredChapterRecord[];
  liveManifest: AppwriteManifestSnapshot | null;
  allowedUsers: AllowedUserRecord[];
  refreshLiveManifest: () => Promise<AppwriteManifestSnapshot | null>;
  addAllowedEmail: (email: string, note?: string) => Promise<void>;
  removeAllowedEmail: (email: string) => Promise<void>;
  syncMirrorsToCloud: (
    onProgress?: (done: number, total: number) => void
  ) => Promise<{ synced: number }>;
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

function isOwnerUser(firebaseUser: User | null): boolean {
  if (!firebaseUser) return false;
  return (
    firebaseUser.emailVerified === true &&
    (firebaseUser.email ?? '').toLowerCase() === OWNER_EMAIL.toLowerCase()
  );
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authErrorDetail, setAuthErrorDetail] = useState<AuthErrorDetail | null>(null);
  const authError = authErrorDetail?.message ?? null;
  const [signingIn, setSigningIn] = useState(false);

  const [mangaCache, setMangaCache] = useState<Record<string, MangaInfo>>({});
  const [loadingSlugs, setLoadingSlugs] = useState<Record<string, boolean>>({});
  const [mangaErrors, setMangaErrors] = useState<Record<string, string | null>>({});
  const inFlightRef = useRef<Partial<Record<string, Promise<MangaInfo | null>>>>({});

  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [history, setHistory] = useState<ReadingHistoryRecord[]>([]);
  const [chapterReads, setChapterReads] = useState<ChapterReadRecord[]>([]);
  const [mirroredChapters, setMirroredChapters] = useState<MirroredChapterRecord[]>([]);
  const [sharedMirrors, setSharedMirrors] = useState<MirroredChapterRecord[]>([]);
  const [liveManifest, setLiveManifest] = useState<AppwriteManifestSnapshot | null>(null);
  const [allowedUsers, setAllowedUsers] = useState<AllowedUserRecord[]>([]);
  const [preferences, setPreferences] = useState<ReaderPreferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    applyThemeClasses(preferences.theme);
  }, [preferences.theme]);

  useEffect(() => {
    void testConnection();
  }, []);

  const verifyUserAuthorized = useCallback(
    async (firebaseUser: User): Promise<{ allowed: boolean; owner: boolean }> => {
      const email = (firebaseUser.email ?? '').toLowerCase();
      if (!firebaseUser.emailVerified || !email) {
        return { allowed: false, owner: false };
      }
      if (email === OWNER_EMAIL.toLowerCase()) {
        return { allowed: true, owner: true };
      }
      const allowed = await checkEmailAllowed(email);
      return { allowed, owner: false };
    },
    []
  );

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      if (!firebaseUser) {
        setUser(null);
        setIsOwner(false);
        setBookmarks([]);
        setHistory([]);
        setChapterReads([]);
        setMirroredChapters([]);
        setSharedMirrors([]);
        setAllowedUsers([]);
        setAuthLoading(false);
        return;
      }

      const check = await verifyUserAuthorized(firebaseUser);
      if (!active) return;

      if (!check.allowed) {
        try {
          await signOut(auth);
        } catch {
          // ignore sign-out error
        }
        setUser(null);
        setIsOwner(false);
        setBookmarks([]);
        setHistory([]);
        setChapterReads([]);
        setMirroredChapters([]);
        setSharedMirrors([]);
        setAllowedUsers([]);
        setAuthErrorDetail({
          message: `Tài khoản ${firebaseUser.email || 'này'} chưa được cấp quyền truy cập. Hãy liên hệ chủ sở hữu để thêm email này vào danh sách được phép.`,
          code: 'auth/not-allowed',
        });
        setAuthLoading(false);
        return;
      }

      setAuthErrorDetail(null);
      setUser(firebaseUser);
      setIsOwner(check.owner);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [verifyUserAuthorized]);

  const buildAuthErrorDetail = useCallback((err: unknown): AuthErrorDetail | null => {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: string }).code)
        : '';

    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }

    const hostname =
      typeof window !== 'undefined' ? window.location.hostname : '';
    const consoleUrl = `https://console.firebase.google.com/project/${encodeURIComponent(
      firebaseConfig.projectId
    )}/authentication/settings`;

    if (code === 'auth/unauthorized-domain') {
      return {
        code,
        unauthorizedDomain: hostname,
        consoleUrl,
        message: `Tên miền "${hostname || 'hiện tại'}" chưa được cấp phép trong Firebase Authentication (Authorized domains). Hãy thêm tên miền này vào Firebase Console rồi thử đăng nhập lại.`,
      };
    }

    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      return {
        code,
        canTryRedirect: true,
        message:
          'Trình duyệt đang chặn cửa sổ bật lên (popup) đăng nhập Google. Bạn có thể cho phép popup hoặc bấm nút chuyển hướng bên dưới.',
      };
    }

    if (code === 'auth/network-request-failed') {
      return {
        code,
        message:
          'Không thể kết nối máy chủ xác thực Google. Vui lòng kiểm tra kết nối mạng hoặc trình chặn quảng cáo rồi thử lại.',
      };
    }

    if (
      code === 'auth/api-key-not-valid.-please-pass-a-valid-api-key.' ||
      code === 'auth/invalid-api-key'
    ) {
      return {
        code,
        message:
          'Cấu hình Firebase API key không hợp lệ hoặc bị giới hạn HTTP referrer trên tên miền này.',
      };
    }

    return {
      code: code || undefined,
      canTryRedirect: true,
      message: code
        ? `Đăng nhập không thành công (${code}). Vui lòng thử lại.`
        : 'Đăng nhập không thành công. Vui lòng thử lại.',
    };
  }, []);

  // Handle completion of signInWithRedirect fallback on external deployments / mobile
  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (cred) => {
        if (!active || !cred?.user) return;
        const check = await verifyUserAuthorized(cred.user);
        if (!check.allowed) {
          await signOut(auth);
          if (active) {
            setAuthErrorDetail({
              code: 'auth/not-allowed',
              message: `Tài khoản ${cred.user.email || 'này'} chưa được cấp quyền truy cập. Hãy liên hệ chủ sở hữu để thêm email này vào danh sách được phép.`,
            });
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error('Firebase redirect auth error:', err);
        const detail = buildAuthErrorDetail(err);
        if (detail) setAuthErrorDetail(detail);
      });
    return () => {
      active = false;
    };
  }, [buildAuthErrorDetail, verifyUserAuthorized]);

  const refreshLiveManifest = useCallback(async (): Promise<AppwriteManifestSnapshot | null> => {
    try {
      const res = await fetch('/api/storage/manifest', { cache: 'no-store' });
      if (!res.ok) return null;
      const data = (await res.json()) as AppwriteManifestSnapshot;
      setLiveManifest(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetch('/api/storage/manifest', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<AppwriteManifestSnapshot>) : null))
      .then((data) => {
        if (!cancelled && data) {
          setLiveManifest(data);
        }
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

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

  // Preload featured manga silently after verified sign-in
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

  // Attach Firestore listeners strictly after verified & authorized sign-in
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    const owner = isOwnerUser(user);

    const unsubBookmarks = subscribeBookmarks(uid, setBookmarks);
    const unsubHistory = subscribeHistory(uid, setHistory);
    const unsubReads = subscribeChapterReads(uid, setChapterReads);
    const unsubPrefs = subscribePreferences(uid, setPreferences);
    const unsubShared = subscribeSharedMirrors(setSharedMirrors);

    const unsubMirrored = owner
      ? subscribeMirroredChapters(uid, setMirroredChapters)
      : () => {};
    const unsubAllowed = owner
      ? subscribeAllowedUsers(setAllowedUsers)
      : () => {};

    return () => {
      unsubBookmarks();
      unsubHistory();
      unsubReads();
      unsubPrefs();
      unsubShared();
      unsubMirrored();
      unsubAllowed();
    };
  }, [user]);

  const signInOwnerRedirect = useCallback(async () => {
    setSigningIn(true);
    setAuthErrorDetail(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      console.error('Firebase redirect sign-in error:', err);
      setAuthErrorDetail(buildAuthErrorDetail(err));
      setSigningIn(false);
    }
  }, [buildAuthErrorDetail]);

  const signInOwner = useCallback(async () => {
    setSigningIn(true);
    setAuthErrorDetail(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const check = await verifyUserAuthorized(cred.user);
      if (!check.allowed) {
        await signOut(auth);
        setAuthErrorDetail({
          code: 'auth/not-allowed',
          message: `Tài khoản ${cred.user.email || 'này'} chưa được cấp quyền truy cập. Hãy liên hệ chủ sở hữu để thêm email này vào danh sách được phép.`,
        });
      }
    } catch (err) {
      console.error('Firebase popup sign-in error:', err);
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code: string }).code)
          : '';

      const isTopLevelWindow =
        typeof window !== 'undefined' && window.self === window.top;
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          console.error('Firebase redirect fallback error:', redirectErr);
          setAuthErrorDetail(buildAuthErrorDetail(redirectErr));
          return;
        }
      }

      setAuthErrorDetail(buildAuthErrorDetail(err));
    } finally {
      setSigningIn(false);
    }
  }, [buildAuthErrorDetail, verifyUserAuthorized]);

  const signOutOwner = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setIsOwner(false);
    setMangaCache({});
    setAllowedUsers([]);
    setMirroredChapters([]);
    setSharedMirrors([]);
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
      if (!user || !isOwnerUser(user) || params.fileIds.length === 0) return;
      await Promise.all([
        saveMirroredChapter(user.uid, params),
        saveSharedMirror(user.uid, params),
      ]);
    },
    [user]
  );

  const addAllowedEmail = useCallback(
    async (email: string, note = '') => {
      if (!user || !isOwnerUser(user)) {
        throw new Error('Chỉ chủ sở hữu mới có quyền quản lý tài khoản.');
      }
      await addAllowedUser(user.uid, { email, note });
    },
    [user]
  );

  const removeAllowedEmail = useCallback(
    async (email: string) => {
      if (!user || !isOwnerUser(user)) {
        throw new Error('Chỉ chủ sở hữu mới có quyền quản lý tài khoản.');
      }
      await removeAllowedUser(email);
    },
    [user]
  );

  const syncMirrorsToCloud = useCallback(
    async (
      onProgress?: (done: number, total: number) => void
    ): Promise<{ synced: number }> => {
      if (!user || !isOwnerUser(user)) return { synced: 0 };

      const latestManifest = (await refreshLiveManifest()) ?? liveManifest;
      const ownerKeys = new Set(
        mirroredChapters.map((m) => `${m.mangaSlug}::${m.chapterNum}`)
      );
      const sharedKeys = new Set(
        sharedMirrors.map((m) => `${m.mangaSlug}::${m.chapterNum}`)
      );

      type MirrorTask = {
        mangaSlug: string;
        chapterNum: number;
        bucketId: string;
        projectId: string;
        endpoint: string;
        fileIds: string[];
        needsOwner: boolean;
        needsShared: boolean;
      };

      const taskMap = new Map<string, MirrorTask>();

      // 1. Ensure existing owner mirroredChapters are also published to sharedMirrors
      for (const rec of mirroredChapters) {
        if (!rec.fileIds.length) continue;
        const key = `${rec.mangaSlug}::${rec.chapterNum}`;
        if (!sharedKeys.has(key)) {
          taskMap.set(key, {
            mangaSlug: rec.mangaSlug,
            chapterNum: rec.chapterNum,
            bucketId: rec.bucketId,
            projectId: rec.projectId,
            endpoint: rec.endpoint,
            fileIds: rec.fileIds,
            needsOwner: false,
            needsShared: true,
          });
        }
      }

      // 2. Push any chapters from liveManifest (background sync) missing in Firestore
      if (latestManifest && latestManifest.projectId && latestManifest.bucketId) {
        for (const [slug, entry] of Object.entries(latestManifest.mangas)) {
          if (entry.coverFileId) {
            const key = `${slug}::-1`;
            const needsOwner = !ownerKeys.has(key);
            const needsShared = !sharedKeys.has(key);
            if (needsOwner || needsShared) {
              taskMap.set(key, {
                mangaSlug: slug,
                chapterNum: -1,
                bucketId: latestManifest.bucketId,
                projectId: latestManifest.projectId,
                endpoint: latestManifest.endpoint,
                fileIds: [entry.coverFileId],
                needsOwner,
                needsShared,
              });
            }
          }
          for (const [chKey, fileIds] of Object.entries(entry.chapters ?? {})) {
            if (!Array.isArray(fileIds) || fileIds.length === 0) continue;
            const num = Number(chKey);
            if (!Number.isFinite(num) || num < 0) continue;
            const key = `${slug}::${num}`;
            const needsOwner = !ownerKeys.has(key);
            const needsShared = !sharedKeys.has(key);
            if (needsOwner || needsShared) {
              taskMap.set(key, {
                mangaSlug: slug,
                chapterNum: num,
                bucketId: latestManifest.bucketId,
                projectId: latestManifest.projectId,
                endpoint: latestManifest.endpoint,
                fileIds,
                needsOwner,
                needsShared,
              });
            }
          }
        }
      }

      const tasks = Array.from(taskMap.values());
      if (tasks.length === 0) {
        onProgress?.(0, 0);
        return { synced: 0 };
      }

      let done = 0;
      const BATCH_SIZE = 10;
      for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
        const chunk = tasks.slice(i, i + BATCH_SIZE);
        await Promise.all(
          chunk.map(async (t) => {
            const ops: Promise<void>[] = [];
            if (t.needsOwner) {
              ops.push(saveMirroredChapter(user.uid, t));
            }
            if (t.needsShared) {
              ops.push(saveSharedMirror(user.uid, t));
            }
            await Promise.all(ops);
            done += 1;
            onProgress?.(done, tasks.length);
          })
        );
      }

      return { synced: done };
    },
    [user, liveManifest, mirroredChapters, sharedMirrors, refreshLiveManifest]
  );

  const mirroredLookup = useMemo(() => {
    const map = new Map<string, MirroredChapterRecord>();
    for (const m of sharedMirrors) {
      map.set(`${m.mangaSlug}::${m.chapterNum}`, m);
    }
    for (const m of mirroredChapters) {
      map.set(`${m.mangaSlug}::${m.chapterNum}`, m);
    }
    return map;
  }, [mirroredChapters, sharedMirrors]);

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
      const liveCoverId = liveManifest?.mangas?.[slug]?.coverFileId;
      if (liveCoverId && liveManifest?.projectId && liveManifest?.bucketId) {
        return buildAppwritePublicUrl(
          liveManifest.endpoint,
          liveManifest.bucketId,
          liveCoverId,
          liveManifest.projectId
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
    [mirroredLookup, liveManifest]
  );

  const getMirroredPageUrls = useCallback(
    (slug: string, chapterNum: number): string[] | null => {
      const rec = mirroredLookup.get(`${slug}::${chapterNum}`);
      if (rec && rec.fileIds.length > 0) {
        return rec.fileIds.map((fileId) =>
          buildAppwritePublicUrl(rec.endpoint, rec.bucketId, fileId, rec.projectId)
        );
      }
      const liveIds =
        liveManifest?.mangas?.[slug]?.chapters?.[String(chapterNum)];
      if (
        Array.isArray(liveIds) &&
        liveIds.length > 0 &&
        liveManifest?.projectId &&
        liveManifest?.bucketId
      ) {
        return liveIds.map((fileId) =>
          buildAppwritePublicUrl(
            liveManifest.endpoint,
            liveManifest.bucketId,
            fileId,
            liveManifest.projectId
          )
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
    [mirroredLookup, liveManifest]
  );

  const getMirroredChaptersSet = useCallback(
    (slug: string): Set<number> => {
      const set = new Set<number>();
      for (const m of sharedMirrors) {
        if (m.mangaSlug === slug && m.chapterNum >= 0 && m.fileIds.length > 0) {
          set.add(m.chapterNum);
        }
      }
      for (const m of mirroredChapters) {
        if (m.mangaSlug === slug && m.chapterNum >= 0 && m.fileIds.length > 0) {
          set.add(m.chapterNum);
        }
      }
      const liveChapters = liveManifest?.mangas?.[slug]?.chapters;
      if (liveChapters && liveManifest?.projectId) {
        for (const [chKey, ids] of Object.entries(liveChapters)) {
          if (Array.isArray(ids) && ids.length > 0) {
            const num = Number(chKey);
            if (Number.isFinite(num) && num >= 0) set.add(num);
          }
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
    [mirroredChapters, sharedMirrors, liveManifest]
  );

  const dimmerOpacity = Math.max(0, Math.min(0.6, (100 - preferences.brightness) / 100));

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      isOwner,
      authLoading,
      authError,
      authErrorDetail,
      signingIn,
      signInOwner,
      signInOwnerRedirect,
      signOutOwner,
      mangaCache,
      loadingSlugs,
      mangaErrors,
      loadManga,
      bookmarks,
      history,
      chapterReads,
      mirroredChapters,
      sharedMirrors,
      liveManifest,
      allowedUsers,
      refreshLiveManifest,
      addAllowedEmail,
      removeAllowedEmail,
      syncMirrorsToCloud,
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
      isOwner,
      authLoading,
      authError,
      authErrorDetail,
      signingIn,
      signInOwner,
      signInOwnerRedirect,
      signOutOwner,
      mangaCache,
      loadingSlugs,
      mangaErrors,
      loadManga,
      bookmarks,
      history,
      chapterReads,
      mirroredChapters,
      sharedMirrors,
      liveManifest,
      allowedUsers,
      refreshLiveManifest,
      addAllowedEmail,
      removeAllowedEmail,
      syncMirrorsToCloud,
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
