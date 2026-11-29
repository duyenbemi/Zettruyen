'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  HardDrive,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useApp } from './AppProvider';
import { ResilientImage } from './ResilientImage';
import type { ChapterItem } from '@/lib/types';

interface MangaDetailViewProps {
  slug: string;
  onBackToHome: () => void;
  onOpenChapter: (slug: string, chapterNum: number, initialPage?: number) => void;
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
  onBackToHome,
  onOpenChapter,
}: MangaDetailViewProps) {
  const {
    mangaCache,
    loadingSlugs,
    mangaErrors,
    loadManga,
    history,
    getChapterReadsForSlug,
    getBookmarksForSlug,
    getMirroredCoverUrl,
    getMirroredChaptersSet,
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
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] text-sm text-[var(--text-secondary)] cursor-pointer"
          >
            Về trang chủ
          </button>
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

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Back Breadcrumb */}
      <div>
        <button
          type="button"
          onClick={onBackToHome}
          className="inline-flex items-center gap-2 min-h-[38px] text-xs sm:text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại thư viện</span>
        </button>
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
              <button
                type="button"
                onClick={() =>
                  onOpenChapter(
                    slug,
                    latestHistory.lastChapterNum,
                    latestHistory.lastPageIndex
                  )
                }
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>
                  Đọc tiếp Chương {latestHistory.lastChapterNum}
                  {latestHistory.lastPageIndex > 0
                    ? ` · Trang ${latestHistory.lastPageIndex + 1}`
                    : ''}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={manga.chapters.length === 0}
                onClick={() => onOpenChapter(slug, firstChapterNum, 0)}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 hover:bg-[var(--accent-hover)] disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>Bắt đầu đọc Chương {firstChapterNum}</span>
              </button>
            )}

            {manga.chapters.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenChapter(slug, manga.latestChapterNum, 0)}
                className="min-h-[46px] px-5 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors whitespace-nowrap cursor-pointer"
              >
                Mới nhất: Chương {manga.latestChapterNum}
              </button>
            )}
          </div>
        </div>
      </section>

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
                <button
                  key={ch.chapterId}
                  type="button"
                  onClick={() =>
                    onOpenChapter(
                      slug,
                      ch.chapterNum,
                      readInfo && !readInfo.completed ? readInfo.lastPageIndex : 0
                    )
                  }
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
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
