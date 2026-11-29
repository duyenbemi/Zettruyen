'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  List,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from './AppProvider';
import { ResilientImage } from './ResilientImage';
import {
  beginChapterPreloadSession,
  initPreloaderEnvironment,
  scheduleCurrentChapterPreload,
  scheduleNextChapterPreload,
  type PreloadablePage,
} from '@/lib/image-preloader';
import type {
  ChapterPagesResponse,
  ImageWidthMode,
  ReadingMode,
  ThemeMode,
} from '@/lib/types';

interface ChapterReaderProps {
  mangaSlug: string;
  chapterNum: number;
  initialPage?: number;
  onNavigateChapter: (chapterNum: number, initialPage?: number) => void;
  onBackToManga: () => void;
}

const chapterClientCache = new Map<string, ChapterPagesResponse>();
const chapterMetaInFlight = new Map<string, Promise<ChapterPagesResponse | null>>();

/**
 * Decoupled chapter metadata/page-list fetcher.
 * Fetches only the lightweight JSON list without touching the DOM or downloading images.
 */
function fetchChapterPageList(
  mangaSlug: string,
  chapterNum: number
): Promise<ChapterPagesResponse | null> {
  const key = `${mangaSlug}::${chapterNum}`;
  const cached = chapterClientCache.get(key);
  if (cached) return Promise.resolve(cached);

  const inFlight = chapterMetaInFlight.get(key);
  if (inFlight) return inFlight;

  const promise = fetch(
    `/api/manga/${encodeURIComponent(mangaSlug)}/chapter/${encodeURIComponent(String(chapterNum))}`
  )
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as ChapterPagesResponse;
      if (json && Array.isArray(json.pages) && json.pages.length > 0) {
        chapterClientCache.set(key, json);
        return json;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      chapterMetaInFlight.delete(key);
    });

  chapterMetaInFlight.set(key, promise);
  return promise;
}

const THEME_OPTIONS: { id: ThemeMode; label: string }[] = [
  { id: 'dark', label: 'Tối dịu' },
  { id: 'oled', label: 'Đen OLED' },
  { id: 'sepia', label: 'Giấy ấm' },
  { id: 'light', label: 'Sáng' },
];

const WIDTH_OPTIONS: { id: ImageWidthMode; label: string; className: string }[] = [
  { id: 'compact', label: 'Thu gọn', className: 'max-w-[680px]' },
  { id: 'fit', label: 'Vừa mắt', className: 'max-w-[820px]' },
  { id: 'wide', label: 'Rộng', className: 'max-w-[1040px]' },
];

export function ChapterReader({
  mangaSlug,
  chapterNum,
  initialPage = 0,
  onNavigateChapter,
  onBackToManga,
}: ChapterReaderProps) {
  const {
    mangaCache,
    loadManga,
    preferences,
    updatePreferences,
    getBookmarksForSlug,
    getChapterReadsForSlug,
    getMirroredPageUrls,
    getMirroredChaptersSet,
    saveBookmark,
    deleteBookmark,
    syncReadingProgress,
  } = useApp();

  const manga = mangaCache[mangaSlug] ?? null;

  useEffect(() => {
    if (!manga) {
      void loadManga(mangaSlug);
    }
  }, [manga, mangaSlug, loadManga]);

  const [data, setData] = useState<ChapterPagesResponse | null>(() => {
    return chapterClientCache.get(`${mangaSlug}::${chapterNum}`) ?? null;
  });
  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(Math.max(0, initialPage));
  const [barsVisible, setBarsVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState<
    'none' | 'chapters' | 'settings' | 'bookmark'
  >('none');
  const [chapterSearch, setChapterSearch] = useState('');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [bookmarkSaving, setBookmarkSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const didInitialScrollRef = useRef(false);
  const lastScrollYRef = useRef(0);
  const lastSyncedRef = useRef<{ chapterNum: number; pageIndex: number }>({
    chapterNum: -1,
    pageIndex: -1,
  });
  const nextChapterPagesRef = useRef<{
    chapterNum: number;
    pages: PreloadablePage[];
  } | null>(null);

  const bookmarksByChapter = useMemo(
    () => getBookmarksForSlug(mangaSlug),
    [getBookmarksForSlug, mangaSlug]
  );
  const chapterReadsMap = useMemo(
    () => getChapterReadsForSlug(mangaSlug),
    [getChapterReadsForSlug, mangaSlug]
  );
  const mirroredChaptersSet = useMemo(
    () => getMirroredChaptersSet(mangaSlug),
    [getMirroredChaptersSet, mangaSlug]
  );
  const mirroredPageUrls = useMemo(
    () => getMirroredPageUrls(mangaSlug, chapterNum),
    [getMirroredPageUrls, mangaSlug, chapterNum]
  );

  // Build effective pages: prioritize public Appwrite CDN URLs when mirrored!
  const resolvedPages = useMemo(() => {
    if (mirroredPageUrls && mirroredPageUrls.length > 0) {
      return mirroredPageUrls.map((appwriteUrl, idx) => {
        const originPage = data?.pages[idx];
        return {
          index: idx,
          primaryUrl: appwriteUrl,
          fallbackUrl: originPage?.url,
          proxyUrl: originPage?.proxyUrl,
          source: 'appwrite' as const,
        };
      });
    }
    return (data?.pages ?? []).map((p) => ({
      index: p.index,
      primaryUrl: p.url,
      fallbackUrl: undefined,
      proxyUrl: p.proxyUrl,
      source: 'zetimage' as const,
    }));
  }, [mirroredPageUrls, data]);

  // Also resolve prev/next chapter from manga cache even if chapter API wasn't needed
  const { prevChapter, nextChapter, chapterName, chapterSlug } = useMemo(() => {
    if (data) {
      return {
        prevChapter: data.prevChapter,
        nextChapter: data.nextChapter,
        chapterName: data.chapterName,
        chapterSlug: data.chapterSlug,
      };
    }
    const list = manga?.chapters ?? [];
    const idx = list.findIndex((c) => c.chapterNum === chapterNum);
    return {
      prevChapter: idx > 0 ? list[idx - 1] : null,
      nextChapter: idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null,
      chapterName: idx >= 0 ? list[idx].chapterName : `Chương ${chapterNum}`,
      chapterSlug: idx >= 0 ? list[idx].chapterSlug : `chuong-${chapterNum}`,
    };
  }, [data, manga, chapterNum]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 2200);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const fetchChapter = useCallback(
    async (targetNum: number, bypassCache = false) => {
      const key = `${mangaSlug}::${targetNum}`;
      if (!bypassCache && chapterClientCache.has(key)) {
        const cached = chapterClientCache.get(key)!;
        setData(cached);
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/manga/${encodeURIComponent(mangaSlug)}/chapter/${encodeURIComponent(String(targetNum))}`
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'Không thể tải ảnh chương này.');
        }
        const json = (await res.json()) as ChapterPagesResponse;
        chapterClientCache.set(key, json);
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Lỗi kết nối nguồn CDN.'
        );
      } finally {
        setLoading(false);
      }
    },
    [mangaSlug]
  );

  // Load chapter asynchronously (skipped if already mirrored to Appwrite or cached!)
  useEffect(() => {
    const key = `${mangaSlug}::${chapterNum}`;
    if (typeof window !== 'undefined' && initialPage === 0) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (chapterClientCache.has(key)) {
      return;
    }

    let cancelled = false;
    fetch(
      `/api/manga/${encodeURIComponent(mangaSlug)}/chapter/${encodeURIComponent(String(chapterNum))}`
    )
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'Không thể tải ảnh chương này.');
        }
        return (await res.json()) as ChapterPagesResponse;
      })
      .then((json) => {
        if (!cancelled) {
          chapterClientCache.set(key, json);
          setData(json);
          setError(null);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Lỗi kết nối nguồn CDN.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mangaSlug, chapterNum, initialPage]);

  // Jump to initialPage once pages mount in vertical mode
  useEffect(() => {
    if (
      resolvedPages.length === 0 ||
      didInitialScrollRef.current ||
      preferences.readingMode !== 'vertical'
    ) {
      return;
    }
    didInitialScrollRef.current = true;
    const safePage = Math.max(0, Math.min(initialPage, resolvedPages.length - 1));
    if (safePage > 0) {
      requestAnimationFrame(() => {
        const targetEl = pageRefs.current[safePage];
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      });
    }
  }, [resolvedPages.length, initialPage, preferences.readingMode]);

  // Track visible page in vertical scroll mode using IntersectionObserver
  useEffect(() => {
    if (resolvedPages.length === 0 || preferences.readingMode !== 'vertical') return;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIndex = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            const idx = Number((entry.target as HTMLElement).dataset.pageIndex);
            if (Number.isFinite(idx)) {
              bestRatio = entry.intersectionRatio;
              bestIndex = idx;
            }
          }
        }
        if (bestIndex >= 0) {
          setCurrentPage(bestIndex);
        }
      },
      {
        rootMargin: '-25% 0px -35% 0px',
        threshold: [0.05, 0.2, 0.5],
      }
    );

    const nodes = pageRefs.current;
    for (const node of nodes) {
      if (node) observer.observe(node);
    }

    return () => observer.disconnect();
  }, [resolvedPages.length, preferences.readingMode]);

  // Auto-hide top/bottom bars when scrolling down in vertical mode
  useEffect(() => {
    if (!preferences.autoHideBars || preferences.readingMode !== 'vertical') {
      return;
    }
    const handleScroll = () => {
      if (drawerOpen !== 'none') return;
      const y = window.scrollY;
      const delta = y - lastScrollYRef.current;
      if (y < 60) {
        setBarsVisible(true);
      } else if (delta > 18) {
        setBarsVisible(false);
      } else if (delta < -26) {
        setBarsVisible(true);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [preferences.autoHideBars, preferences.readingMode, drawerOpen]);

  // Sync reading progress to Firestore (debounced)
  useEffect(() => {
    if (resolvedPages.length === 0) return;
    if (
      lastSyncedRef.current.chapterNum === chapterNum &&
      lastSyncedRef.current.pageIndex === currentPage
    ) {
      return;
    }

    const isFirstSyncForChapter = lastSyncedRef.current.chapterNum !== chapterNum;
    const delay = isFirstSyncForChapter ? 350 : 1200;

    const timer = setTimeout(() => {
      lastSyncedRef.current = { chapterNum, pageIndex: currentPage };
      void syncReadingProgress({
        mangaSlug,
        mangaTitle: manga?.title ?? mangaSlug,
        coverUrl:
          manga?.coverUrl ??
          `https://cdn3.zetimage.com/thumb/${mangaSlug}.jpg`,
        chapterNum,
        chapterName,
        chapterSlug,
        pageIndex: currentPage,
        totalPages: resolvedPages.length,
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [
    resolvedPages.length,
    chapterNum,
    chapterName,
    chapterSlug,
    currentPage,
    mangaSlug,
    manga?.title,
    manga?.coverUrl,
    syncReadingProgress,
  ]);

  // Start a clean preload session for this chapter so stale lower-priority work yields immediately
  useEffect(() => {
    initPreloaderEnvironment();
    beginChapterPreloadSession(`${mangaSlug}::${chapterNum}`);
    nextChapterPagesRef.current = null;
  }, [mangaSlug, chapterNum]);

  // Adaptive priority preloading: 15-20 immediate pages + background vertical/short chapter warming
  useEffect(() => {
    if (resolvedPages.length === 0) return;
    scheduleCurrentChapterPreload({
      pages: resolvedPages,
      currentIndex: currentPage,
      readingMode: preferences.readingMode,
    });
  }, [resolvedPages, currentPage, preferences.readingMode]);

  // Decoupled next-chapter metadata fetch at >= 60%, progressive image preload at 60%-90%, full idle preload at >= 90%
  useEffect(() => {
    if (!nextChapter || resolvedPages.length === 0) return;
    const progress = (currentPage + 1) / resolvedPages.length;
    if (progress < 0.6) return;

    const nextNum = nextChapter.chapterNum;
    let cancelled = false;

    const triggerNextChapterImages = (nextPages: PreloadablePage[]) => {
      if (cancelled || nextPages.length === 0) return;
      nextChapterPagesRef.current = { chapterNum: nextNum, pages: nextPages };
      scheduleNextChapterPreload({ pages: nextPages, progress });
    };

    // Fast path: already resolved for this next chapter
    if (
      nextChapterPagesRef.current &&
      nextChapterPagesRef.current.chapterNum === nextNum
    ) {
      triggerNextChapterImages(nextChapterPagesRef.current.pages);
      return;
    }

    // Fast path: next chapter is already mirrored on public Appwrite CDN (zero metadata fetch needed!)
    const mirroredNext = getMirroredPageUrls(mangaSlug, nextNum);
    if (mirroredNext && mirroredNext.length > 0) {
      const cachedOrigin = chapterClientCache.get(`${mangaSlug}::${nextNum}`);
      const nextPages: PreloadablePage[] = mirroredNext.map((url, idx) => ({
        primaryUrl: url,
        fallbackUrl: cachedOrigin?.pages[idx]?.url,
        proxyUrl: cachedOrigin?.pages[idx]?.proxyUrl,
      }));
      triggerNextChapterImages(nextPages);
      return;
    }

    // Decoupled lightweight metadata fetch first, then progressive image preload
    void fetchChapterPageList(mangaSlug, nextNum).then((json) => {
      if (cancelled || !json || json.pages.length === 0) return;
      const nextPages: PreloadablePage[] = json.pages.map((p) => ({
        primaryUrl: p.url,
        proxyUrl: p.proxyUrl,
      }));
      triggerNextChapterImages(nextPages);
    });

    return () => {
      cancelled = true;
    };
  }, [nextChapter, resolvedPages.length, currentPage, mangaSlug, getMirroredPageUrls]);

  const existingBookmark = bookmarksByChapter.get(chapterNum) ?? null;

  const openBookmarkDrawer = useCallback(() => {
    setBookmarkNote(existingBookmark?.note ?? '');
    setDrawerOpen('bookmark');
    setBarsVisible(true);
  }, [existingBookmark?.note]);

  const handleSaveBookmark = useCallback(async () => {
    if (resolvedPages.length === 0) return;
    setBookmarkSaving(true);
    try {
      await saveBookmark({
        mangaSlug,
        mangaTitle: manga?.title ?? mangaSlug,
        coverUrl:
          manga?.coverUrl ??
          `https://cdn3.zetimage.com/thumb/${mangaSlug}.jpg`,
        chapterNum,
        chapterName,
        chapterSlug,
        pageIndex: currentPage,
        totalPages: resolvedPages.length,
        note: bookmarkNote.trim(),
      });
      setDrawerOpen('none');
      showToast(`Đã đánh dấu ${chapterName} · Trang ${currentPage + 1}`);
    } finally {
      setBookmarkSaving(false);
    }
  }, [
    resolvedPages.length,
    saveBookmark,
    mangaSlug,
    manga?.title,
    manga?.coverUrl,
    chapterNum,
    chapterName,
    chapterSlug,
    currentPage,
    bookmarkNote,
    showToast,
  ]);

  const handleQuickBookmark = useCallback(async () => {
    if (resolvedPages.length === 0) return;
    await saveBookmark({
      mangaSlug,
      mangaTitle: manga?.title ?? mangaSlug,
      coverUrl:
        manga?.coverUrl ??
        `https://cdn3.zetimage.com/thumb/${mangaSlug}.jpg`,
      chapterNum,
      chapterName,
      chapterSlug,
      pageIndex: currentPage,
      totalPages: resolvedPages.length,
      note: existingBookmark?.note ?? '',
    });
    showToast(`Đã đánh dấu Trang ${currentPage + 1}/${resolvedPages.length}`);
  }, [
    resolvedPages.length,
    saveBookmark,
    mangaSlug,
    manga?.title,
    manga?.coverUrl,
    chapterNum,
    chapterName,
    chapterSlug,
    currentPage,
    existingBookmark?.note,
    showToast,
  ]);

  const handleRemoveBookmark = useCallback(async () => {
    if (!existingBookmark) return;
    setBookmarkSaving(true);
    try {
      await deleteBookmark(existingBookmark.id);
      setDrawerOpen('none');
      showToast('Đã xóa đánh dấu chương này');
    } finally {
      setBookmarkSaving(false);
    }
  }, [existingBookmark, deleteBookmark, showToast]);

  const jumpToPage = useCallback(
    (pageIndex: number) => {
      if (resolvedPages.length === 0) return;
      const clamped = Math.max(0, Math.min(pageIndex, resolvedPages.length - 1));
      setCurrentPage(clamped);
      if (preferences.readingMode === 'vertical') {
        const el = pageRefs.current[clamped];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [resolvedPages.length, preferences.readingMode]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        setDrawerOpen('none');
        return;
      }

      if (drawerOpen !== 'none') return;

      if (e.key === 'ArrowRight') {
        if (preferences.readingMode === 'paged' && resolvedPages.length > 0) {
          e.preventDefault();
          if (currentPage < resolvedPages.length - 1) {
            jumpToPage(currentPage + 1);
          } else if (nextChapter) {
            onNavigateChapter(nextChapter.chapterNum, 0);
          }
        } else if (e.shiftKey && nextChapter) {
          e.preventDefault();
          onNavigateChapter(nextChapter.chapterNum, 0);
        }
      } else if (e.key === 'ArrowLeft') {
        if (preferences.readingMode === 'paged' && resolvedPages.length > 0) {
          e.preventDefault();
          if (currentPage > 0) {
            jumpToPage(currentPage - 1);
          } else if (prevChapter) {
            onNavigateChapter(prevChapter.chapterNum, 0);
          }
        } else if (e.shiftKey && prevChapter) {
          e.preventDefault();
          onNavigateChapter(prevChapter.chapterNum, 0);
        }
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        void handleQuickBookmark();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setDrawerOpen('chapters');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setDrawerOpen('settings');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    drawerOpen,
    preferences.readingMode,
    resolvedPages.length,
    currentPage,
    jumpToPage,
    nextChapter,
    prevChapter,
    onNavigateChapter,
    handleQuickBookmark,
  ]);

  const widthClass =
    WIDTH_OPTIONS.find((w) => w.id === preferences.imageWidth)?.className ??
    'max-w-[820px]';

  const drawerChapters = useMemo(() => {
    const all = manga?.chapters ?? [];
    const reversed = [...all].reverse();
    if (!chapterSearch.trim()) return reversed;
    const q = chapterSearch.trim().toLowerCase();
    return reversed.filter(
      (c) =>
        String(c.chapterNum).includes(q) ||
        c.chapterName.toLowerCase().includes(q)
    );
  }, [manga?.chapters, chapterSearch]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (drawerOpen !== 'none') {
      setDrawerOpen('none');
      return;
    }
    if (preferences.readingMode === 'paged' && resolvedPages.length > 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.28) {
        if (currentPage > 0) {
          jumpToPage(currentPage - 1);
        } else if (prevChapter) {
          onNavigateChapter(prevChapter.chapterNum, 0);
        }
        return;
      }
      if (relX > 0.72) {
        if (currentPage < resolvedPages.length - 1) {
          jumpToPage(currentPage + 1);
        } else if (nextChapter) {
          onNavigateChapter(nextChapter.chapterNum, 0);
        }
        return;
      }
    }
    setBarsVisible((v) => !v);
  };

  const isUsingAppwriteCdn = Boolean(mirroredPageUrls && mirroredPageUrls.length > 0);
  const showLoadingState = loading && resolvedPages.length === 0;
  const showErrorState = Boolean(error) && resolvedPages.length === 0;

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] select-none">
      {/* Floating Top Bar */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 h-13 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/94 backdrop-blur-md transition-transform duration-200 ${
          barsVisible ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="mx-auto max-w-5xl h-full px-3 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={onBackToManga}
              aria-label="Quay lại trang truyện"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen('chapters')}
              className="min-w-0 text-left px-2 py-1 rounded-lg hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              <p className="text-xs text-[var(--text-muted)] truncate max-w-[160px] sm:max-w-[260px]">
                {manga?.title ?? mangaSlug}
              </p>
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {chapterName}
                </p>
                {isUsingAppwriteCdn && (
                  <span className="text-[11px] font-medium text-emerald-400 whitespace-nowrap">
                    · Appwrite
                  </span>
                )}
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={openBookmarkDrawer}
              aria-label="Đánh dấu trang hiện tại"
              className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                existingBookmark
                  ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
              }`}
            >
              <Bookmark
                className={`w-5 h-5 ${existingBookmark ? 'fill-current' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen('chapters')}
              aria-label="Mở danh sách chương"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              <List className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen('settings')}
              aria-label="Cài đặt đọc truyện"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Subtle Progress Hairline at Top when bars are hidden */}
      {!barsVisible && resolvedPages.length > 0 && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-30 h-[2px] bg-transparent pointer-events-none"
        >
          <div
            className="h-full bg-[var(--accent)]/70 transition-all duration-150"
            style={{ width: `${((currentPage + 1) / resolvedPages.length) * 100}%` }}
          />
        </div>
      )}

      {/* Main Reader Canvas */}
      <main
        onClick={handleCanvasClick}
        className="pt-14 pb-24 min-h-dvh flex flex-col items-center"
      >
        {showLoadingState ? (
          <div className="flex-1 w-full flex flex-col items-center justify-center px-6 py-24 gap-3">
            <div className="w-7 h-7 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
            <p className="text-sm text-[var(--text-secondary)]">
              Đang tải Chương {chapterNum}...
            </p>
          </div>
        ) : showErrorState ? (
          <div className="my-20 mx-4 w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
            <h2 className="font-editorial text-xl font-semibold mb-2">
              Không thể tải chương này
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mb-6">{error}</p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void fetchChapter(chapterNum, true);
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Thử lại
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onBackToManga();
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] text-sm text-[var(--text-secondary)] cursor-pointer"
              >
                Về mục lục
              </button>
            </div>
          </div>
        ) : resolvedPages.length > 0 && preferences.readingMode === 'vertical' ? (
          <div className={`w-full ${widthClass} mx-auto`}>
            <div className="flex flex-col">
              {resolvedPages.map((page, idx) => (
                <div
                  key={`${mangaSlug}-${chapterNum}-${page.index}`}
                  ref={(el) => {
                    pageRefs.current[idx] = el;
                  }}
                  data-page-index={idx}
                  className="w-full"
                >
                  <ResilientImage
                    key={`${mangaSlug}-${chapterNum}-${page.index}-${page.source}`}
                    src={page.primaryUrl}
                    fallbackSrc={page.fallbackUrl}
                    proxySrc={page.proxyUrl}
                    alt={`${chapterName} - Trang ${idx + 1}`}
                    loading={
                      idx < 4 ||
                      (idx >= currentPage - 1 && idx <= currentPage + 6) ||
                      Math.abs(idx - initialPage) <= 3
                        ? 'eager'
                        : 'lazy'
                    }
                    fetchPriority={
                      idx >= currentPage && idx <= currentPage + 2 ? 'high' : 'auto'
                    }
                    pageLabel={`Trang ${idx + 1} / ${resolvedPages.length}`}
                    aspectFallbackClass="min-h-[420px] sm:min-h-[600px]"
                    className="w-full h-auto block"
                  />
                </div>
              ))}
            </div>

            {/* End-of-Chapter Action Bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="mx-4 sm:mx-0 mt-10 mb-6 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 text-center space-y-5"
            >
              <div className="space-y-1">
                <p className="text-xs text-[var(--text-muted)]">
                  Kết thúc {chapterName}
                </p>
                <h2 className="font-editorial text-xl font-semibold">
                  {nextChapter
                    ? `Tiếp theo: ${nextChapter.chapterName}`
                    : 'Bạn đã đọc tới chương mới nhất'}
                </h2>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                {prevChapter && (
                  <button
                    type="button"
                    onClick={() => onNavigateChapter(prevChapter.chapterNum, 0)}
                    className="min-h-[46px] px-5 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Chương trước
                  </button>
                )}

                {nextChapter ? (
                  <button
                    type="button"
                    onClick={() => onNavigateChapter(nextChapter.chapterNum, 0)}
                    className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Đọc {nextChapter.chapterName}</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onBackToManga}
                    className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
                  >
                    Về trang truyện
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  aria-label="Cuộn lên đầu chương"
                  className="min-h-[46px] min-w-[46px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : resolvedPages[currentPage] ? (
          <div
            className={`w-full ${widthClass} mx-auto flex-1 flex flex-col items-center justify-center px-0 sm:px-4`}
          >
            <ResilientImage
              key={`${mangaSlug}-${chapterNum}-paged-${currentPage}-${resolvedPages[currentPage].source}`}
              src={resolvedPages[currentPage].primaryUrl}
              fallbackSrc={resolvedPages[currentPage].fallbackUrl}
              proxySrc={resolvedPages[currentPage].proxyUrl}
              alt={`${chapterName} - Trang ${currentPage + 1}`}
              loading="eager"
              fetchPriority="high"
              pageLabel={`Trang ${currentPage + 1} / ${resolvedPages.length}`}
              aspectFallbackClass="min-h-[65dvh]"
              className="w-full h-auto max-h-[84dvh] object-contain block mx-auto"
            />
            <p className="mt-4 text-xs text-[var(--text-muted)] text-center px-4">
              Chạm cạnh trái / phải hoặc dùng phím ← → để lật trang · Chạm giữa màn hình để ẩn/hiện thanh công cụ
            </p>
          </div>
        ) : null}
      </main>

      {/* Floating Bottom Navigation Bar */}
      <footer
        className={`fixed bottom-0 left-0 right-0 z-40 h-14 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/94 backdrop-blur-md transition-transform duration-200 ${
          barsVisible ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div className="mx-auto max-w-5xl h-full px-3 sm:px-5 flex items-center gap-3">
          <button
            type="button"
            disabled={!prevChapter}
            onClick={() =>
              prevChapter && onNavigateChapter(prevChapter.chapterNum, 0)
            }
            aria-label="Chương trước"
            className="min-h-[42px] px-2.5 sm:px-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-35 hover:border-[var(--accent)] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Trước</span>
          </button>

          <div className="flex-1 flex items-center gap-3 min-w-0">
            <input
              type="range"
              min={0}
              max={Math.max(0, resolvedPages.length - 1)}
              value={Math.min(currentPage, Math.max(0, resolvedPages.length - 1))}
              onChange={(e) => jumpToPage(Number(e.target.value))}
              aria-label="Chuyển nhanh đến trang"
              className="w-full accent-[var(--accent)] cursor-pointer h-1.5"
            />
            <span className="font-mono-num text-xs text-[var(--text-secondary)] whitespace-nowrap shrink-0 min-w-[54px] text-right">
              {resolvedPages.length > 0
                ? `${currentPage + 1}/${resolvedPages.length}`
                : '--/--'}
            </span>
          </div>

          <button
            type="button"
            disabled={!nextChapter}
            onClick={() =>
              nextChapter && onNavigateChapter(nextChapter.chapterNum, 0)
            }
            aria-label="Chương tiếp theo"
            className="min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[var(--accent)] text-[#111215] text-xs font-semibold disabled:opacity-35 hover:bg-[var(--accent-hover)] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <span className="hidden sm:inline">Sau</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* Toast Confirmation */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs sm:text-sm font-medium text-[var(--text-primary)] shadow-lg shadow-black/30 whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}

      {/* Backdrop for Drawers */}
      {drawerOpen !== 'none' && (
        <div
          onClick={() => setDrawerOpen('none')}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]"
          aria-hidden="true"
        />
      )}

      {/* Chapter List Drawer */}
      {drawerOpen === 'chapters' && (
        <aside
          aria-label="Danh sách chương"
          className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-sm bg-[var(--bg-surface)] border-l border-[var(--border-hairline)] flex flex-col"
        >
          <div className="p-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-editorial text-lg font-semibold">
                Chọn chương
              </h2>
              <p className="font-mono-num text-xs text-[var(--text-muted)]">
                {manga?.totalChapters ?? 0} chương
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen('none')}
              aria-label="Đóng danh sách chương"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-3 border-b border-[var(--border-hairline)]">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                value={chapterSearch}
                onChange={(e) => setChapterSearch(e.target.value)}
                placeholder="Tìm số chương..."
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]/60">
            {drawerChapters.map((ch) => {
              const isCurrent = ch.chapterNum === chapterNum;
              const isRead = chapterReadsMap.has(ch.chapterNum);
              const isMarked = bookmarksByChapter.has(ch.chapterNum);
              const isMirrored = mirroredChaptersSet.has(ch.chapterNum);
              return (
                <button
                  key={ch.chapterId}
                  type="button"
                  onClick={() => {
                    setDrawerOpen('none');
                    onNavigateChapter(ch.chapterNum, 0);
                  }}
                  className={`w-full min-h-[48px] px-4 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'hover:bg-[var(--bg-surface-subtle)]/60'
                  }`}
                >
                  <span
                    className={`font-mono-num text-sm ${
                      isCurrent
                        ? 'font-semibold'
                        : isRead
                        ? 'text-[var(--text-muted)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {ch.chapterName}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {isMirrored && (
                      <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    {isMarked && (
                      <Bookmark className="w-3.5 h-3.5 text-[var(--accent)] fill-current" />
                    )}
                    {isRead && !isCurrent && (
                      <Check className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* Reader Settings Sheet */}
      {drawerOpen === 'settings' && (
        <aside
          aria-label="Cài đặt đọc truyện"
          className="fixed bottom-0 left-0 right-0 sm:top-0 sm:left-auto sm:w-96 z-50 rounded-t-3xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-6 max-h-[85dvh] overflow-y-auto"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg font-semibold">
              Cài đặt đọc
            </h2>
            <button
              type="button"
              onClick={() => setDrawerOpen('none')}
              aria-label="Đóng cài đặt"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Chế độ màu bảo vệ mắt
            </p>
            <div className="grid grid-cols-2 gap-2">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void updatePreferences({ theme: opt.id })}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    preferences.theme === opt.id
                      ? 'bg-[var(--accent)] text-[#111215]'
                      : 'bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Kiểu đọc
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'vertical', label: 'Cuộn dọc liên tục' },
                  { id: 'paged', label: 'Lật từng trang' },
                ] as { id: ReadingMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void updatePreferences({ readingMode: opt.id })}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    preferences.readingMode === opt.id
                      ? 'bg-[var(--accent)] text-[#111215]'
                      : 'bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Độ rộng khung truyện (máy tính bảng / laptop)
            </p>
            <div className="grid grid-cols-3 gap-2">
              {WIDTH_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void updatePreferences({ imageWidth: opt.id })}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    preferences.imageWidth === opt.id
                      ? 'bg-[var(--accent)] text-[#111215]'
                      : 'bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
                <Sun className="w-3.5 h-3.5" />
                Độ sáng đọc đêm
              </span>
              <span className="font-mono-num text-[var(--text-primary)]">
                {preferences.brightness}%
              </span>
            </div>
            <input
              type="range"
              min={45}
              max={100}
              step={5}
              value={preferences.brightness}
              onChange={(e) =>
                void updatePreferences({ brightness: Number(e.target.value) })
              }
              aria-label="Điều chỉnh độ sáng màn hình"
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-2 border-t border-[var(--border-hairline)]">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Tự ẩn thanh công cụ
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Ẩn khi cuộn xuống để tập trung đọc
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.autoHideBars}
              onClick={() =>
                void updatePreferences({ autoHideBars: !preferences.autoHideBars })
              }
              className={`w-12 h-7 rounded-full transition-colors p-1 cursor-pointer shrink-0 ${
                preferences.autoHideBars
                  ? 'bg-[var(--accent)]'
                  : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  preferences.autoHideBars
                    ? 'translate-x-5 bg-[#111215]'
                    : 'translate-x-0 bg-[var(--text-muted)]'
                }`}
              />
            </button>
          </div>
        </aside>
      )}

      {/* Bookmark Sheet */}
      {drawerOpen === 'bookmark' && resolvedPages.length > 0 && (
        <aside
          aria-label="Đánh dấu trang"
          className="fixed bottom-0 left-0 right-0 sm:top-1/2 sm:left-1/2 sm:bottom-auto sm:right-auto sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-md z-50 rounded-t-3xl sm:rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-editorial text-lg font-semibold">
                {existingBookmark ? 'Cập nhật đánh dấu' : 'Đánh dấu trang này'}
              </h2>
              <p className="font-mono-num text-xs text-[var(--accent)] mt-0.5">
                {chapterName} · Trang {currentPage + 1} / {resolvedPages.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen('none')}
              aria-label="Đóng hộp đánh dấu"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="bookmark-note-input"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Ghi chú cá nhân (không bắt buộc)
            </label>
            <textarea
              id="bookmark-note-input"
              rows={3}
              maxLength={300}
              value={bookmarkNote}
              onChange={(e) => setBookmarkNote(e.target.value)}
              placeholder="Ví dụ: Cảnh hay, chi tiết quan trọng cần đọc lại..."
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={bookmarkSaving}
              onClick={() => void handleSaveBookmark()}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {bookmarkSaving ? 'Đang lưu...' : 'Lưu đánh dấu'}
            </button>
            {existingBookmark && (
              <button
                type="button"
                disabled={bookmarkSaving}
                onClick={() => void handleRemoveBookmark()}
                aria-label="Xóa đánh dấu"
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] text-sm text-red-400 hover:border-red-400/50 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Xóa</span>
              </button>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
