'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownUp,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  CloudUpload,
  HardDrive,
  Loader2,
  Pause,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { useApp } from './AppProvider';
import { ResilientImage } from './ResilientImage';
import {
  getChapterHref,
  type BackgroundSyncJob,
  type ChapterItem,
} from '@/lib/types';

interface MangaDetailViewProps {
  slug: string;
  onOpenChapter: (slug: string, chapterNum: number, initialPage?: number) => void;
  onOpenStorageTab?: () => void;
}

type ChapterFilter = 'all' | 'unread' | 'read' | 'bookmarked';

function formatShortDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function MangaDetailView({
  slug,
  onOpenChapter,
  onOpenStorageTab,
}: MangaDetailViewProps) {
  const {
    isOwner,
    mangaCache,
    loadingSlugs,
    mangaErrors,
    loadManga,
    history,
    getChapterReadsForSlug,
    getBookmarksForSlug,
    getMirroredCoverUrl,
    getMirroredChaptersSet,
    refreshLiveManifest,
    syncMirrorsToCloud,
  } = useApp();

  const manga = mangaCache[slug] ?? null;
  const mangaLoading = Boolean(loadingSlugs[slug]) || (!manga && !mangaErrors[slug]);
  const mangaError = mangaErrors[slug] ?? null;

  useEffect(() => {
    if (!manga && !mangaErrors[slug]) {
      void loadManga(slug);
    }
  }, [slug, manga, mangaErrors, loadManga]);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [filter, setFilter] = useState<ChapterFilter>('all');
  const [expandedDesc, setExpandedDesc] = useState(false);

  // Owner background CDN sync modal & live status
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncScope, setSyncScope] = useState<'all' | 'range'>('all');
  const [syncFrom, setSyncFrom] = useState(1);
  const [syncTo, setSyncTo] = useState(50);
  const [syncSkipMirrored, setSyncSkipMirrored] = useState(true);
  const [startingSync, setStartingSync] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<BackgroundSyncJob | null>(null);
  const prevJobStatusRef = useRef<string | null>(null);

  const chapterReadsMap = useMemo(
    () => getChapterReadsForSlug(slug),
    [getChapterReadsForSlug, slug]
  );
  const bookmarksByChapter = useMemo(
    () => getBookmarksForSlug(slug),
    [getBookmarksForSlug, slug]
  );
  const mirroredChaptersSet = useMemo(
    () => getMirroredChaptersSet(slug),
    [getMirroredChaptersSet, slug]
  );
  const mirroredCoverUrl = getMirroredCoverUrl(slug);

  const latestHistory = useMemo(
    () => history.find((h) => h.mangaSlug === slug) ?? null,
    [history, slug]
  );

  // Fetch active background job for this manga (owner only)
  const fetchJobStatus = useCallback(async () => {
    if (!isOwner || !auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/storage/jobs', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: BackgroundSyncJob[] };
      const match =
        (data.jobs ?? []).find(
          (j) =>
            j.slug === slug && (j.status === 'running' || j.status === 'queued')
        ) ??
        (data.jobs ?? []).find((j) => j.slug === slug) ??
        null;

      const prevStatus = prevJobStatusRef.current;
      prevJobStatusRef.current = match?.status ?? null;
      setActiveJob(match);

      if (
        (prevStatus === 'running' || prevStatus === 'queued') &&
        match &&
        match.status !== 'running' &&
        match.status !== 'queued'
      ) {
        await refreshLiveManifest();
        void syncMirrorsToCloud();
      }
    } catch {
      // ignore transient polling errors
    }
  }, [isOwner, slug, refreshLiveManifest, syncMirrorsToCloud]);

  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    const run = async () => {
      if (!auth.currentUser) return;
      try {
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch('/api/storage/jobs', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { jobs?: BackgroundSyncJob[] };
        if (cancelled) return;
        const match =
          (data.jobs ?? []).find(
            (j) =>
              j.slug === slug && (j.status === 'running' || j.status === 'queued')
          ) ??
          (data.jobs ?? []).find((j) => j.slug === slug) ??
          null;
        prevJobStatusRef.current = match?.status ?? null;
        setActiveJob(match);
      } catch {
        // ignore
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [isOwner, slug]);

  const isJobActive =
    activeJob?.status === 'running' || activeJob?.status === 'queued';

  useEffect(() => {
    if (!isOwner || !isJobActive) return;
    const timer = setInterval(() => {
      void fetchJobStatus();
      void refreshLiveManifest();
    }, 3500);
    return () => clearInterval(timer);
  }, [isOwner, isJobActive, fetchJobStatus, refreshLiveManifest]);

  const handleStartBackgroundSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !manga || !auth.currentUser || startingSync) return;
    setStartingSync(true);
    setSyncFeedback(null);

    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/storage/jobs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          slug,
          mangaTitle: manga.title,
          fromChapter: syncScope === 'range' ? syncFrom : null,
          toChapter: syncScope === 'range' ? syncTo : null,
          skipMirrored: syncSkipMirrored,
          includeCover: true,
          skipChapters: syncSkipMirrored ? Array.from(mirroredChaptersSet) : [],
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        job?: BackgroundSyncJob;
      };

      if (!res.ok) {
        throw new Error(body.error || `Không thể khởi chạy đồng bộ ngầm (HTTP ${res.status}).`);
      }

      if (body.job) {
        prevJobStatusRef.current = body.job.status;
        setActiveJob(body.job);
      }
      setSyncModalOpen(false);
    } catch (err) {
      setSyncFeedback(
        err instanceof Error ? err.message : 'Không thể khởi chạy đồng bộ ngầm.'
      );
    } finally {
      setStartingSync(false);
    }
  };

  const handleCancelJob = async () => {
    if (!isOwner || !activeJob || !auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      await fetch(`/api/storage/jobs?id=${encodeURIComponent(activeJob.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      void fetchJobStatus();
    } catch {
      // ignore
    }
  };

  const filteredChapters = useMemo<ChapterItem[]>(() => {
    if (!manga) return [];
    let list = [...manga.chapters];

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (c) =>
          String(c.chapterNum).includes(q) ||
          c.chapterName.toLowerCase().includes(q)
      );
    }

    if (filter === 'read') {
      list = list.filter((c) => chapterReadsMap.has(c.chapterNum));
    } else if (filter === 'unread') {
      list = list.filter((c) => !chapterReadsMap.has(c.chapterNum));
    } else if (filter === 'bookmarked') {
      list = list.filter((c) => bookmarksByChapter.has(c.chapterNum));
    }

    list.sort((a, b) =>
      sortOrder === 'desc'
        ? b.chapterNum - a.chapterNum
        : a.chapterNum - b.chapterNum
    );
    return list;
  }, [manga, searchQuery, filter, sortOrder, chapterReadsMap, bookmarksByChapter]);

  if (mangaLoading && !manga) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="h-9 w-36 rounded-lg bg-[var(--bg-surface)]" />
        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-8">
          <div className="aspect-[3/4] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]" />
          <div className="space-y-4 py-2">
            <div className="h-9 w-2/3 rounded-lg bg-[var(--bg-surface)]" />
            <div className="h-4 w-1/2 rounded-lg bg-[var(--bg-surface)]" />
            <div className="h-24 w-full rounded-lg bg-[var(--bg-surface)]" />
            <div className="h-12 w-48 rounded-xl bg-[var(--bg-surface)]" />
          </div>
        </div>
      </div>
    );
  }

  if (mangaError && !manga) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center max-w-lg mx-auto my-12 space-y-5">
        <h2 className="font-editorial text-xl font-semibold">
          Chưa thể tải dữ liệu truyện
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">{mangaError}</p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void loadManga(slug, true)}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Thử tải lại
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] text-sm text-[var(--text-secondary)] cursor-pointer"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  if (!manga) return null;

  const firstChapterNum = manga.chapters[0]?.chapterNum ?? 1;
  const readCount = chapterReadsMap.size;

  const handleJumpSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    const numeric = Number(trimmed);
    const exact = manga.chapters.find((c) => c.chapterNum === numeric);
    if (exact) {
      onOpenChapter(slug, exact.chapterNum, 0);
    } else if (filteredChapters.length === 1) {
      onOpenChapter(slug, filteredChapters[0].chapterNum, 0);
    }
  };

  const activeProgressPercent =
    activeJob && activeJob.totalTargets > 0
      ? Math.min(
          100,
          Math.round(
            ((activeJob.completedTargets + activeJob.failedTargets) /
              activeJob.totalTargets) *
              100
          )
        )
      : 0;

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Back Breadcrumb */}
      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 min-h-[38px] text-xs sm:text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại thư viện</span>
        </Link>
      </div>

      {/* Split Hero Section */}
      <section className="grid grid-cols-1 md:grid-cols-[220px_1fr] lg:grid-cols-[248px_1fr] gap-6 sm:gap-8 items-start">
        <div className="mx-auto md:mx-0 w-48 sm:w-56 md:w-full rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <ResilientImage
            src={mirroredCoverUrl ?? manga.coverUrl}
            fallbackSrc={mirroredCoverUrl ? manga.coverUrl : undefined}
            proxySrc={`/api/image?url=${encodeURIComponent(manga.coverUrl)}`}
            alt={`Ảnh bìa ${manga.title}`}
            loading="eager"
            aspectFallbackClass="aspect-[3/4]"
            className="w-full aspect-[3/4] object-cover block"
          />
        </div>

        <div className="flex flex-col justify-between space-y-5 min-w-0">
          <div className="space-y-3">
            <h1 className="font-editorial text-2xl sm:text-4xl font-semibold tracking-tight text-balance text-[var(--text-primary)]">
              {manga.title}
            </h1>

            {/* Clean Unboxed Metadata Line */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[var(--text-secondary)]">
              <span>{manga.genres.join(' · ')}</span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                /
              </span>
              <span className="font-mono-num">
                {manga.totalChapters} chương
              </span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                /
              </span>
              <span>{manga.status}</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>Tác giả: {manga.author}</span>
              <span>·</span>
              <span>Nhóm dịch: {manga.translator}</span>
              {readCount > 0 && (
                <>
                  <span>·</span>
                  <span className="font-mono-num">
                    Đã đọc {readCount}/{manga.totalChapters} chương
                  </span>
                </>
              )}
              {mirroredChaptersSet.size > 0 && (
                <>
                  <span>·</span>
                  <span className="font-mono-num text-[var(--accent)]">
                    Appwrite CDN: {mirroredChaptersSet.size}/{manga.totalChapters} chương
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Synopsis */}
          {manga.description && (
            <div className="max-w-2xl">
              <p
                className={`text-sm sm:text-[15px] leading-relaxed text-[var(--text-secondary)] ${
                  expandedDesc ? '' : 'line-clamp-3 sm:line-clamp-4'
                }`}
              >
                {manga.description}
              </p>
              {manga.description.length > 190 && (
                <button
                  type="button"
                  onClick={() => setExpandedDesc((e) => !e)}
                  className="mt-1.5 text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {expandedDesc ? 'Thu gọn' : 'Xem thêm giới thiệu'}
                </button>
              )}
            </div>
          )}

          {/* Primary Action Row */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {latestHistory ? (
              <Link
                href={getChapterHref(
                  slug,
                  latestHistory.lastChapterNum,
                  latestHistory.lastPageIndex
                )}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>
                  Đọc tiếp Chương {latestHistory.lastChapterNum}
                  {latestHistory.lastPageIndex > 0
                    ? ` · Trang ${latestHistory.lastPageIndex + 1}`
                    : ''}
                </span>
              </Link>
            ) : manga.chapters.length > 0 ? (
              <Link
                href={getChapterHref(slug, firstChapterNum, 0)}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>Bắt đầu đọc Chương {firstChapterNum}</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 opacity-45 whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4" />
                <span>Chưa có chương</span>
              </button>
            )}

            {manga.chapters.length > 0 && (
              <Link
                href={getChapterHref(slug, manga.latestChapterNum, 0)}
                className="min-h-[46px] px-5 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors whitespace-nowrap cursor-pointer flex items-center"
              >
                Mới nhất: Chương {manga.latestChapterNum}
              </Link>
            )}

            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  if (manga.chapters.length > 0) {
                    setSyncFrom(Math.min(...manga.chapters.map((c) => c.chapterNum)));
                    setSyncTo(Math.max(...manga.chapters.map((c) => c.chapterNum)));
                  }
                  setSyncFeedback(null);
                  setSyncModalOpen(true);
                }}
                className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                {isJobActive ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                ) : (
                  <CloudUpload className="w-4 h-4 text-[var(--accent)]" />
                )}
                <span>{isJobActive ? 'Đang lưu kho CDN...' : 'Lưu kho CDN'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Live Background Sync Banner for this Manga (Owner only) */}
      {isOwner && activeJob && (isJobActive || activeJob.status === 'failed') && (
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {isJobActive ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
              ) : (
                <HardDrive className="w-4 h-4 text-red-400 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                  {activeJob.status === 'queued'
                    ? 'Đang chờ đồng bộ ngầm lên Appwrite CDN'
                    : activeJob.status === 'running'
                    ? `Đang đồng bộ ngầm: ${activeJob.currentLabel ?? '...'}`
                    : `Đồng bộ ngầm gặp lỗi: ${activeJob.error ?? 'Không xác định'}`}
                </p>
                <p className="font-mono-num text-xs text-[var(--text-muted)]">
                  Xong {activeJob.completedTargets}/{activeJob.totalTargets} chương
                  {activeJob.failedTargets > 0 ? ` · Lỗi ${activeJob.failedTargets}` : ''}
                  {activeJob.skippedTargets > 0 ? ` · Bỏ qua ${activeJob.skippedTargets}` : ''}
                  {' · Bạn có thể đóng web, máy chủ vẫn tiếp tục chạy'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isJobActive && (
                <button
                  type="button"
                  onClick={() => void handleCancelJob()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-400/40 bg-red-500/10 text-xs font-medium text-red-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Dừng</span>
                </button>
              )}
              {onOpenStorageTab && (
                <button
                  type="button"
                  onClick={onOpenStorageTab}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Xem Kho CDN
                </button>
              )}
            </div>
          </div>

          {isJobActive && (
            <div className="h-1.5 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${Math.max(4, activeProgressPercent)}%` }}
              />
            </div>
          )}
        </section>
      )}

      {/* Hairline Divider */}
      <hr className="border-[var(--border-hairline)]" />

      {/* Chapter List Section */}
      <section aria-labelledby="chapter-list-heading" className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <h2
              id="chapter-list-heading"
              className="font-editorial text-xl sm:text-2xl font-semibold tracking-tight"
            >
              Danh sách chương
            </h2>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              {filteredChapters.length} / {manga.totalChapters}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <form
              onSubmit={handleJumpSearch}
              className="relative flex-1 sm:flex-none sm:w-56"
            >
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm hoặc nhập số chương..."
                aria-label="Tìm chương theo số"
                className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
              />
            </form>

            <button
              type="button"
              onClick={() => setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'))}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs sm:text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowDownUp className="w-4 h-4" />
              <span>{sortOrder === 'desc' ? 'Mới nhất' : 'Từ chương 1'}</span>
            </button>
          </div>
        </div>

        {/* Interactive Filter Segmented Control */}
        <div
          role="tablist"
          aria-label="Lọc danh sách chương"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] max-w-full overflow-x-auto"
        >
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'unread', label: 'Chưa đọc' },
              { id: 'read', label: 'Đã đọc' },
              { id: 'bookmarked', label: 'Đã đánh dấu' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Responsive Chapter Grid */}
        {filteredChapters.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-12 px-6 text-center">
            <p className="text-sm text-[var(--text-secondary)]">
              Không tìm thấy chương phù hợp với bộ lọc hiện tại.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredChapters.map((ch) => {
              const readInfo = chapterReadsMap.get(ch.chapterNum);
              const bookmarkInfo = bookmarksByChapter.get(ch.chapterNum);
              const isMirrored = mirroredChaptersSet.has(ch.chapterNum);
              const isLastRead =
                latestHistory?.lastChapterNum === ch.chapterNum;

              return (
                <Link
                  key={ch.chapterId}
                  href={getChapterHref(
                    slug,
                    ch.chapterNum,
                    readInfo && !readInfo.completed ? readInfo.lastPageIndex : 0
                  )}
                  className={`group text-left min-h-[58px] px-4 py-3 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    isLastRead
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]'
                      : readInfo
                      ? 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/50'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent)]/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-medium font-mono-num truncate ${
                          readInfo && !isLastRead
                            ? 'text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)] group-hover:text-[var(--accent)]'
                        }`}
                      >
                        {ch.chapterName}
                      </span>
                      {isLastRead && (
                        <span className="text-[11px] font-medium text-[var(--accent)] whitespace-nowrap">
                          Đang đọc
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-[var(--text-muted)] font-mono-num">
                      {ch.updatedAt && <span>{formatShortDate(ch.updatedAt)}</span>}
                      {readInfo && (
                        <>
                          {ch.updatedAt && <span aria-hidden="true">·</span>}
                          <span>
                            {readInfo.completed
                              ? 'Hoàn thành'
                              : `Trang ${readInfo.lastPageIndex + 1}/${readInfo.totalPages}`}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isMirrored && (
                      <HardDrive
                        className="w-3.5 h-3.5 text-emerald-400"
                        aria-label="Đã lưu trên Appwrite CDN"
                      />
                    )}
                    {bookmarkInfo && (
                      <Bookmark
                        className="w-4 h-4 text-[var(--accent)] fill-current"
                        aria-label="Đã đánh dấu"
                      />
                    )}
                    {readInfo?.completed && (
                      <Check
                        className="w-4 h-4 text-[var(--text-muted)]"
                        aria-label="Đã đọc xong"
                      />
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Background CDN Sync Modal (Owner Only) */}
      {isOwner && syncModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cdn-sync-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2
                  id="cdn-sync-modal-title"
                  className="font-editorial text-xl font-semibold text-[var(--text-primary)]"
                >
                  Lưu kho CDN Appwrite
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {manga.title} · Đã lưu {mirroredChaptersSet.size}/{manga.totalChapters} chương
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                aria-label="Đóng hộp thoại"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleStartBackgroundSync(e)} className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSyncScope('all')}
                  className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    syncScope === 'all'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  }`}
                >
                  Toàn bộ ({manga.totalChapters} chương)
                </button>
                <button
                  type="button"
                  onClick={() => setSyncScope('range')}
                  className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    syncScope === 'range'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  }`}
                >
                  Chọn khoảng chương
                </button>
              </div>

              {syncScope === 'range' && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="block text-xs text-[var(--text-secondary)]">
                      Từ chương
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step="any"
                      value={syncFrom}
                      onChange={(e) => setSyncFrom(Number(e.target.value) || 0)}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-xs text-[var(--text-secondary)]">
                      Đến chương
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step="any"
                      value={syncTo}
                      onChange={(e) => setSyncTo(Number(e.target.value) || 0)}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                </div>
              )}

              <label className="flex items-center gap-2.5 text-xs sm:text-sm text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncSkipMirrored}
                  onChange={(e) => setSyncSkipMirrored(e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)] rounded cursor-pointer"
                />
                <span>Bỏ qua chương đã có trên Appwrite</span>
              </label>

              <p className="text-xs text-[var(--text-muted)] leading-relaxed rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
                Tiến trình sẽ chạy ngầm trên máy chủ (tự tải ảnh bìa + các chương và lưu vào bucket{' '}
                <span className="font-mono-num">zimg</span>). Bạn có thể đóng tab hoặc đọc truyện khác mà không làm gián đoạn quá trình tải.
              </p>

              {syncFeedback && (
                <p
                  role="alert"
                  className="text-xs text-red-400 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2"
                >
                  {syncFeedback}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSyncModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={startingSync}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                >
                  {startingSync ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudUpload className="w-4 h-4" />
                  )}
                  <span>{startingSync ? 'Đang khởi chạy...' : 'Chạy đồng bộ ngầm'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
