'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useApp } from './AppProvider';
import { ResilientImage } from './ResilientImage';
import {
  FEATURED_MANGA_SLUG,
  type CatalogMangaItem,
  type CatalogPageResponse,
} from '@/lib/types';

interface HomeCatalogViewProps {
  onOpenManga: (slug: string) => void;
  onOpenChapter: (slug: string, chapterNum: number, initialPage?: number) => void;
  onOpenStorageTab: () => void;
}

export function HomeCatalogView({
  onOpenManga,
  onOpenChapter,
  onOpenStorageTab,
}: HomeCatalogViewProps) {
  const {
    isOwner,
    mangaCache,
    history,
    getMirroredCoverUrl,
    getMirroredChaptersSet,
  } = useApp();

  const [catalogItems, setCatalogItems] = useState<CatalogMangaItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<CatalogMangaItem[] | null>(
    null
  );
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Initial catalog crawl from /api/catalog?page=1
  useEffect(() => {
    let cancelled = false;
    fetch('/api/catalog?page=1')
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'Không thể tải danh sách truyện.');
        }
        return (await res.json()) as CatalogPageResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setCatalogItems(data.items);
          setPage(data.page);
          setHasMore(data.hasMore);
          setCatalogError(null);
          setCatalogLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(
            err instanceof Error ? err.message : 'Lỗi kết nối danh sách truyện.'
          );
          setCatalogLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced live search against /api/search?q=...
  useEffect(() => {
    const q = searchInput.trim();
    if (q.length < 2) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      fetch(`/api/search?q=${encodeURIComponent(q)}`)
        .then(async (res) => {
          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error || 'Không thể tìm kiếm lúc này.');
          }
          return (await res.json()) as { items: CatalogMangaItem[] };
        })
        .then((data) => {
          if (!cancelled) {
            setSearchResults(data.items);
            setSearching(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setSearchError(
              err instanceof Error ? err.message : 'Lỗi tìm kiếm truyện.'
            );
            setSearching(false);
          }
        });
    }, 360);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchInput]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = await fetch(`/api/catalog?page=${nextPage}`);
      if (!res.ok) throw new Error('Không thể tải thêm truyện.');
      const data = (await res.json()) as CatalogPageResponse;
      setCatalogItems((prev) => {
        const seen = new Set(prev.map((i) => i.slug));
        const merged = [...prev];
        for (const item of data.items) {
          if (!seen.has(item.slug)) {
            seen.add(item.slug);
            merged.push(item);
          }
        }
        return merged;
      });
      setPage(data.page);
      setHasMore(data.hasMore);
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Không thể tải thêm trang.'
      );
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, page]);

  const handleReloadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await fetch('/api/catalog?page=1');
      if (!res.ok) throw new Error('Không thể tải danh sách truyện.');
      const data = (await res.json()) as CatalogPageResponse;
      setCatalogItems(data.items);
      setPage(data.page);
      setHasMore(data.hasMore);
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Lỗi tải danh sách truyện.'
      );
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const featuredManga = mangaCache[FEATURED_MANGA_SLUG] ?? null;
  const featuredHistory = useMemo(
    () => history.find((h) => h.mangaSlug === FEATURED_MANGA_SLUG) ?? null,
    [history]
  );
  const featuredMirroredCount = getMirroredChaptersSet(FEATURED_MANGA_SLUG).size;
  const featuredCoverPrimary =
    getMirroredCoverUrl(FEATURED_MANGA_SLUG) ??
    featuredManga?.coverUrl ??
    'https://cdn3.zetimage.com/thumb/thien-dao-do-thu-quan.jpg';
  const featuredCoverFallback =
    featuredManga?.coverUrl ??
    'https://cdn3.zetimage.com/thumb/thien-dao-do-thu-quan.jpg';

  const trimmedQuery = searchInput.trim();
  const isSearchMode = trimmedQuery.length >= 2;

  return (
    <div className="space-y-10">
      {/* Top Search & Header Row */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-balance">
              Thư viện truyện tranh
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)]">
              Nguồn cập nhật từ ZetTruyen · Hỗ trợ chuyển đổi lưu trữ sang CDN Appwrite
            </p>
          </div>

          <div className="relative w-full sm:w-80 lg:w-96">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                const val = e.target.value;
                setSearchInput(val);
                if (val.trim().length < 2) {
                  setSearchResults(null);
                  setSearchError(null);
                  setSearching(false);
                }
              }}
              placeholder="Tìm tên truyện tranh..."
              aria-label="Tìm kiếm truyện tranh"
              className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearchResults(null);
                  setSearchError(null);
                  setSearching(false);
                }}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Live Search Results View */}
      {isSearchMode ? (
        <section aria-label="Kết quả tìm kiếm" className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-editorial text-xl font-semibold">
              Kết quả cho “{trimmedQuery}”
            </h2>
            {searchResults && !searching && (
              <span className="font-mono-num text-xs text-[var(--text-muted)]">
                {searchResults.length} truyện
              </span>
            )}
          </div>

          {searching ? (
            <div className="py-16 flex items-center justify-center gap-2.5 text-sm text-[var(--text-secondary)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              <span>Đang tìm kiếm trên ZetTruyen...</span>
            </div>
          ) : searchError ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
              <p className="text-sm text-[var(--text-secondary)]">{searchError}</p>
            </div>
          ) : searchResults && searchResults.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center space-y-2">
              <p className="text-base font-medium text-[var(--text-primary)]">
                Không tìm thấy truyện phù hợp
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                Thử tìm bằng từ khóa ngắn hơn hoặc không dấu (ví dụ: thien dao, hiep khach).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
              {(searchResults ?? []).map((item) => {
                const mirroredCover = getMirroredCoverUrl(item.slug);
                return (
                  <button
                    key={item.slug}
                    type="button"
                    onClick={() => onOpenManga(item.slug)}
                    className="group text-left flex flex-col gap-2.5 cursor-pointer"
                  >
                    <div className="w-full rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                      <ResilientImage
                        src={mirroredCover ?? item.coverUrl}
                        fallbackSrc={mirroredCover ? item.coverUrl : undefined}
                        proxySrc={`/api/image?url=${encodeURIComponent(item.coverUrl)}`}
                        alt={item.title}
                        aspectFallbackClass="aspect-[3/4]"
                        className="w-full aspect-[3/4] object-cover block group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] line-clamp-2 leading-snug transition-colors">
                        {item.title}
                      </h3>
                      <p className="font-mono-num text-xs text-[var(--text-muted)] truncate">
                        {item.latestChapterName || 'Xem chi tiết'}
                        {item.genres.length > 0 ? ` · ${item.genres[0]}` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Featured Spotlight: Thiên Đạo Đồ Thư Quán */}
          <section
            aria-label="Truyện ưu tiên"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-7"
          >
            <div className="grid grid-cols-1 md:grid-cols-[176px_1fr] gap-6 items-center">
              <button
                type="button"
                onClick={() => onOpenManga(FEATURED_MANGA_SLUG)}
                className="mx-auto md:mx-0 w-40 md:w-full rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-canvas)] cursor-pointer block"
              >
                <ResilientImage
                  src={featuredCoverPrimary}
                  fallbackSrc={
                    featuredCoverPrimary !== featuredCoverFallback
                      ? featuredCoverFallback
                      : undefined
                  }
                  proxySrc={`/api/image?url=${encodeURIComponent(featuredCoverFallback)}`}
                  alt="Thiên Đạo Đồ Thư Quán"
                  loading="eager"
                  aspectFallbackClass="aspect-[3/4]"
                  className="w-full aspect-[3/4] object-cover block hover:scale-[1.02] transition-transform duration-200"
                />
              </button>

              <div className="space-y-4 min-w-0">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--accent)]">
                    Bộ truyện ưu tiên ·{' '}
                    {featuredMirroredCount > 0
                      ? `Đã lưu ${featuredMirroredCount}/${featuredManga?.totalChapters ?? 321} chương trên Appwrite`
                      : 'Sẵn sàng đồng bộ lên Appwrite zimg'}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenManga(FEATURED_MANGA_SLUG)}
                    className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-left text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                  >
                    {featuredManga?.title ?? 'Thiên Đạo Đồ Thư Quán'}
                  </button>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {(featuredManga?.genres ?? ['Action', 'Manhua', 'Mystery', 'Truyện Màu']).join(' · ')}{' '}
                    <span className="text-[var(--text-muted)]">/</span>{' '}
                    <span className="font-mono-num">
                      {featuredManga?.totalChapters ?? 321} chương
                    </span>
                  </p>
                </div>

                <p className="text-sm text-[var(--text-secondary)] leading-relaxed line-clamp-3 max-w-2xl">
                  {featuredManga?.description ??
                    'Trương Huyền xuyên không đến dị giới, trở thành một giáo viên bình thường nhưng bất ngờ sở hữu Thiên Đạo Đồ Thư Quán trong đầu. Mọi bí mật và khuyết điểm võ học đều hiện ra rõ ràng trước mắt.'}
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {featuredHistory ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenChapter(
                          FEATURED_MANGA_SLUG,
                          featuredHistory.lastChapterNum,
                          featuredHistory.lastPageIndex
                        )
                      }
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>
                        Đọc tiếp Chương {featuredHistory.lastChapterNum}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenChapter(FEATURED_MANGA_SLUG, 1, 0)}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center gap-2 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>Đọc Chương 1</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenManga(FEATURED_MANGA_SLUG)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Danh sách chương</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  {isOwner && (
                    <button
                      type="button"
                      onClick={onOpenStorageTab}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <HardDrive className="w-4 h-4" />
                      <span>Đồng bộ Appwrite</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Continue Reading Strip (if multiple manga read) */}
          {history.length > 0 && (
            <section aria-label="Đang đọc gần đây" className="space-y-4">
              <h2 className="font-editorial text-xl font-semibold tracking-tight">
                Đọc tiếp gần đây
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {history.slice(0, 3).map((item) => {
                  const mirroredCover = getMirroredCoverUrl(item.mangaSlug);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        onOpenChapter(
                          item.mangaSlug,
                          item.lastChapterNum,
                          item.lastPageIndex
                        )
                      }
                      className="flex items-center gap-3.5 p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent)]/70 transition-colors text-left cursor-pointer"
                    >
                      <div className="w-12 h-16 rounded-lg overflow-hidden border border-[var(--border-hairline)] shrink-0 bg-[var(--bg-canvas)]">
                        <ResilientImage
                          src={mirroredCover ?? item.coverUrl}
                          fallbackSrc={mirroredCover ? item.coverUrl : undefined}
                          proxySrc={`/api/image?url=${encodeURIComponent(item.coverUrl)}`}
                          alt={item.mangaTitle}
                          aspectFallbackClass="h-16"
                          className="w-12 h-16 object-cover block"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {item.mangaTitle}
                        </p>
                        <p className="font-mono-num text-xs text-[var(--accent)] truncate">
                          {item.lastChapterName} · Trang {item.lastPageIndex + 1}
                        </p>
                        <div className="h-1 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent)]"
                            style={{
                              width: `${Math.min(100, Math.max(6, item.progressPercent))}%`,
                            }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Multi-Manga Catalog Grid */}
          <section aria-labelledby="catalog-grid-heading" className="space-y-5">
            <div className="flex items-baseline justify-between gap-4">
              <div className="flex items-baseline gap-3">
                <h2
                  id="catalog-grid-heading"
                  className="font-editorial text-xl sm:text-2xl font-semibold tracking-tight"
                >
                  Truyện mới cập nhật
                </h2>
                {catalogItems.length > 0 && (
                  <span className="font-mono-num text-xs text-[var(--text-muted)]">
                    {catalogItems.length} bộ
                  </span>
                )}
              </div>
            </div>

            {catalogLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5 animate-pulse">
                {Array.from({ length: 10 }).map((_, idx) => (
                  <div key={idx} className="space-y-2.5">
                    <div className="aspect-[3/4] rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]" />
                    <div className="h-4 w-4/5 rounded bg-[var(--bg-surface)]" />
                    <div className="h-3 w-1/2 rounded bg-[var(--bg-surface)]" />
                  </div>
                ))}
              </div>
            ) : catalogError && catalogItems.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center space-y-4">
                <p className="text-sm text-[var(--text-secondary)]">
                  {catalogError}
                </p>
                <button
                  type="button"
                  onClick={() => void handleReloadCatalog()}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Tải lại danh sách
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
                  {catalogItems.map((item) => {
                    const mirroredCover = getMirroredCoverUrl(item.slug);
                    const mirroredChCount = getMirroredChaptersSet(item.slug).size;
                    return (
                      <button
                        key={item.slug}
                        type="button"
                        onClick={() => onOpenManga(item.slug)}
                        className="group text-left flex flex-col gap-2.5 cursor-pointer"
                      >
                        <div className="w-full rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                          <ResilientImage
                            src={mirroredCover ?? item.coverUrl}
                            fallbackSrc={mirroredCover ? item.coverUrl : undefined}
                            proxySrc={`/api/image?url=${encodeURIComponent(item.coverUrl)}`}
                            alt={item.title}
                            aspectFallbackClass="aspect-[3/4]"
                            className="w-full aspect-[3/4] object-cover block group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        </div>
                        <div className="space-y-1 min-w-0">
                          <h3 className="text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] line-clamp-2 leading-snug transition-colors">
                            {item.title}
                          </h3>
                          <p className="font-mono-num text-xs text-[var(--text-muted)] truncate">
                            {item.latestChapterName || 'Xem chương'}
                            {mirroredChCount > 0 ? ` · CDN riêng` : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {hasMore && (
                  <div className="pt-4 flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void handleLoadMore()}
                      className="min-h-[44px] px-6 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-60 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>
                        {loadingMore ? 'Đang tải thêm...' : 'Tải thêm truyện'}
                      </span>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
