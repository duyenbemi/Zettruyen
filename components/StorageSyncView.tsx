'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CloudUpload,
  HardDrive,
  Loader2,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { useApp } from './AppProvider';
import {
  FEATURED_MANGA_SLUG,
  type AppwriteStatusResponse,
} from '@/lib/types';

interface MirrorLogEntry {
  id: string;
  label: string;
  status: 'ok' | 'error';
  detail: string;
}

export function StorageSyncView() {
  const {
    mangaCache,
    loadManga,
    getMirroredChaptersSet,
    getMirroredCoverUrl,
    recordMirroredManifest,
  } = useApp();

  const [status, setStatus] = useState<AppwriteStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [fromChapter, setFromChapter] = useState(1);
  const [toChapter, setToChapter] = useState(10);
  const [skipMirrored, setSkipMirrored] = useState(true);

  const [syncing, setSyncing] = useState(false);
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [logs, setLogs] = useState<MirrorLogEntry[]>([]);
  const abortRef = useRef(false);

  const featuredManga = mangaCache[FEATURED_MANGA_SLUG] ?? null;

  const fetchStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/storage/status', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as AppwriteStatusResponse;
        setStatus(json);
      }
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/storage/status', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<AppwriteStatusResponse>) : null))
      .then((json) => {
        if (!cancelled) {
          if (json) setStatus(json);
          setStatusLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!featuredManga) {
      void loadManga(FEATURED_MANGA_SLUG);
    }
  }, [featuredManga, loadManga]);

  const mirroredSet = getMirroredChaptersSet(FEATURED_MANGA_SLUG);
  const hasMirroredCover = Boolean(getMirroredCoverUrl(FEATURED_MANGA_SLUG));
  const totalChapters = featuredManga?.totalChapters ?? 321;

  const mirroredPercent = useMemo(() => {
    if (totalChapters <= 0) return 0;
    return Math.min(100, Math.round((mirroredSet.size / totalChapters) * 100));
  }, [mirroredSet.size, totalChapters]);

  const appendLog = useCallback((entry: MirrorLogEntry) => {
    setLogs((prev) => [entry, ...prev].slice(0, 60));
  }, []);

  const mirrorSingleTarget = useCallback(
    async (payload: { slug: string; type: 'cover' | 'chapter'; chapterNum?: number }) => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Bạn cần đăng nhập để đồng bộ ảnh.');
      }
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/storage/mirror', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        slug?: string;
        chapterNum?: number;
        bucketId?: string;
        projectId?: string;
        endpoint?: string;
        fileIds?: string[];
        uploadedCount?: number;
        skippedCount?: number;
      };

      if (!res.ok) {
        throw new Error(body.error || `Lỗi đồng bộ (HTTP ${res.status})`);
      }

      if (body.bucketId && body.projectId && body.endpoint && Array.isArray(body.fileIds)) {
        await recordMirroredManifest({
          mangaSlug: payload.slug,
          chapterNum: payload.type === 'cover' ? -1 : Number(payload.chapterNum ?? 0),
          bucketId: body.bucketId,
          projectId: body.projectId,
          endpoint: body.endpoint,
          fileIds: body.fileIds,
        });
      }

      return {
        uploadedCount: body.uploadedCount ?? 0,
        skippedCount: body.skippedCount ?? 0,
        total: body.fileIds?.length ?? 0,
      };
    },
    [recordMirroredManifest]
  );

  const handleMirrorCover = async () => {
    if (syncing) return;
    setSyncing(true);
    setCurrentLabel('Ảnh bìa Thiên Đạo Đồ Thư Quán');
    setTotalCount(1);
    setDoneCount(0);
    try {
      const result = await mirrorSingleTarget({
        slug: FEATURED_MANGA_SLUG,
        type: 'cover',
      });
      setDoneCount(1);
      appendLog({
        id: `cover-${Date.now()}`,
        label: 'Ảnh bìa Thiên Đạo Đồ Thư Quán',
        status: 'ok',
        detail:
          result.skippedCount > 0
            ? 'Đã có sẵn trên Appwrite zimg'
            : 'Đã tải lên Appwrite zimg',
      });
    } catch (err) {
      appendLog({
        id: `cover-err-${Date.now()}`,
        label: 'Ảnh bìa Thiên Đạo Đồ Thư Quán',
        status: 'error',
        detail: err instanceof Error ? err.message : 'Lỗi không xác định',
      });
    } finally {
      setSyncing(false);
      setCurrentLabel(null);
    }
  };

  const handleStartBatch = async (rangeStart: number, rangeEnd: number) => {
    if (syncing || !featuredManga) return;
    const minCh = Math.min(rangeStart, rangeEnd);
    const maxCh = Math.max(rangeStart, rangeEnd);

    const targets = featuredManga.chapters.filter((ch) => {
      if (ch.chapterNum < minCh || ch.chapterNum > maxCh) return false;
      if (skipMirrored && mirroredSet.has(ch.chapterNum)) return false;
      return true;
    });

    if (targets.length === 0) {
      appendLog({
        id: `noop-${Date.now()}`,
        label: `Chương ${minCh} → ${maxCh}`,
        status: 'ok',
        detail: 'Tất cả chương trong khoảng này đã được lưu trên Appwrite.',
      });
      return;
    }

    abortRef.current = false;
    setSyncing(true);
    setTotalCount(targets.length);
    setDoneCount(0);

    // Sync cover first if not mirrored yet
    if (!hasMirroredCover) {
      try {
        setCurrentLabel('Ảnh bìa Thiên Đạo Đồ Thư Quán');
        await mirrorSingleTarget({ slug: FEATURED_MANGA_SLUG, type: 'cover' });
      } catch {
        // continue with chapters
      }
    }

    let completed = 0;
    for (const ch of targets) {
      if (abortRef.current) break;
      setCurrentLabel(ch.chapterName);
      try {
        const res = await mirrorSingleTarget({
          slug: FEATURED_MANGA_SLUG,
          type: 'chapter',
          chapterNum: ch.chapterNum,
        });
        appendLog({
          id: `ch-${ch.chapterNum}-${Date.now()}`,
          label: ch.chapterName,
          status: 'ok',
          detail: `${res.total} ảnh (tải mới ${res.uploadedCount}, đã có ${res.skippedCount})`,
        });
      } catch (err) {
        appendLog({
          id: `ch-err-${ch.chapterNum}-${Date.now()}`,
          label: ch.chapterName,
          status: 'error',
          detail: err instanceof Error ? err.message : 'Lỗi tải chương',
        });
      }
      completed += 1;
      setDoneCount(completed);
    }

    setSyncing(false);
    setCurrentLabel(null);
  };

  const handleStop = () => {
    abortRef.current = true;
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div className="space-y-1">
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight">
            Kho lưu trữ CDN Appwrite
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)]">
            Sao lưu ảnh truyện sang bucket công khai <span className="font-mono-num">zimg</span> — sau khi hoàn tất có thể thu hồi API key, web tự ưu tiên ảnh từ Appwrite
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          className="self-start sm:self-auto min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Kiểm tra kết nối
        </button>
      </div>

      {/* Appwrite Connection Status Panel */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Cấu hình Bucket Appwrite</h2>
          </div>
          {statusLoading ? (
            <span className="text-xs text-[var(--text-muted)]">Đang kiểm tra...</span>
          ) : status?.configured ? (
            <span className="text-xs font-medium text-emerald-400 flex items-center gap-1.5">
              <Check className="w-4 h-4" />
              Sẵn sàng ghi ảnh
            </span>
          ) : status?.hasProjectId ? (
            <span className="text-xs font-medium text-emerald-400 flex items-center gap-1.5">
              <Check className="w-4 h-4" />
              Đang dùng CDN công khai (chỉ đọc)
            </span>
          ) : (
            <span className="text-xs font-medium text-amber-400 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" />
              Cần bổ sung Project ID
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 space-y-0.5">
            <p className="text-[var(--text-muted)] text-xs">Bucket mục tiêu</p>
            <p className="font-mono-num text-[var(--text-primary)]">
              {status?.bucketName ?? 'zimg'} · {status?.bucketId ?? '6b0bf31c0006d51df023'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 space-y-0.5">
            <p className="text-[var(--text-muted)] text-xs">Endpoint Appwrite</p>
            <p className="font-mono-num text-[var(--text-primary)] truncate">
              {status?.endpoint ?? 'https://cloud.appwrite.io/v1'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 space-y-0.5">
            <p className="text-[var(--text-muted)] text-xs">APP_WRITE_API_KEY (files.read, files.write)</p>
            <p className="font-medium text-[var(--text-primary)]">
              {status?.hasApiKey ? 'Đã cấu hình trên máy chủ' : 'Chưa thiết lập (chế độ chỉ đọc CDN công khai)'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 space-y-0.5">
            <p className="text-[var(--text-muted)] text-xs">APPWRITE_PROJECT_ID</p>
            <p className="font-medium text-[var(--text-primary)]">
              {status?.hasProjectId ? 'Đã cấu hình trên máy chủ' : 'Chưa có trong tệp .env'}
            </p>
          </div>
        </div>

        {status && !status.hasProjectId && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs sm:text-sm text-[var(--text-primary)] space-y-2 leading-relaxed">
            <p className="font-medium text-amber-300">
              Quyền API key (files.read + files.write) đã đủ, chỉ cần thêm Project ID để bắt đầu đẩy ảnh:
            </p>
            <p className="text-[var(--text-secondary)]">
              Thêm dòng <span className="font-mono-num text-[var(--text-primary)]">APPWRITE_PROJECT_ID=&quot;...&quot;</span> (và{' '}
              <span className="font-mono-num text-[var(--text-primary)]">APPWRITE_ENDPOINT=&quot;https://sgp.cloud.appwrite.io/v1&quot;</span> nếu bạn chọn region Singapore/Frankfurt) vào tệp <span className="font-mono-num">.env</span>, sau đó tải lại để bắt đầu đồng bộ.
            </p>
          </div>
        )}
      </section>

      {/* Featured Manga Sync Control: Thiên Đạo Đồ Thư Quán */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-editorial text-xl font-semibold">
              Thiên Đạo Đồ Thư Quán
            </h2>
            <p className="font-mono-num text-xs text-[var(--text-secondary)]">
              Đã lưu {mirroredSet.size} / {totalChapters} chương ({mirroredPercent}%) · Ảnh bìa:{' '}
              {hasMirroredCover ? 'Đã dùng Appwrite' : 'Chưa đồng bộ'}
            </p>
          </div>

          <button
            type="button"
            disabled={syncing || !status?.configured}
            onClick={() => void handleMirrorCover()}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            {hasMirroredCover ? 'Cập nhật lại ảnh bìa' : 'Đồng bộ ảnh bìa'}
          </button>
        </div>

        {/* Overall Progress Bar */}
        <div className="h-2 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${mirroredPercent}%` }}
          />
        </div>

        {/* Batch Range Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="space-y-1.5">
            <span className="block text-xs text-[var(--text-secondary)]">
              Từ chương
            </span>
            <input
              type="number"
              min={1}
              max={322}
              value={fromChapter}
              onChange={(e) => setFromChapter(Number(e.target.value) || 1)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs text-[var(--text-secondary)]">
              Đến chương
            </span>
            <input
              type="number"
              min={1}
              max={322}
              value={toChapter}
              onChange={(e) => setToChapter(Number(e.target.value) || 1)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="flex items-center gap-2.5 min-h-[42px] text-xs sm:text-sm text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={skipMirrored}
              onChange={(e) => setSkipMirrored(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)] rounded cursor-pointer"
            />
            <span>Bỏ qua chương đã đồng bộ</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!syncing ? (
            <>
              <button
                type="button"
                disabled={!status?.configured || !featuredManga}
                onClick={() => void handleStartBatch(fromChapter, toChapter)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-45 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <CloudUpload className="w-4 h-4" />
                <span>
                  Đồng bộ Chương {Math.min(fromChapter, toChapter)} –{' '}
                  {Math.max(fromChapter, toChapter)}
                </span>
              </button>

              <button
                type="button"
                disabled={!status?.configured || !featuredManga}
                onClick={() => {
                  const maxNum = featuredManga?.latestChapterNum ?? 322;
                  setFromChapter(1);
                  setToChapter(maxNum);
                  void handleStartBatch(1, maxNum);
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <Play className="w-4 h-4" />
                <span>Đồng bộ toàn bộ ({totalChapters} chương)</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleStop}
              className="min-h-[44px] px-5 py-2.5 rounded-xl border border-red-400/50 bg-red-500/10 text-red-300 text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
              <span>Tạm dừng sau chương hiện tại</span>
            </button>
          )}
        </div>

        {/* Live Sync Progress */}
        {syncing && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="flex items-center gap-2 text-[var(--text-primary)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                Đang tải lên: {currentLabel}
              </span>
              <span className="font-mono-num text-[var(--text-secondary)]">
                {doneCount} / {totalCount}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-200"
                style={{
                  width: `${totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Sync Activity History */}
        {logs.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Nhật ký đồng bộ phiên này
            </p>
            <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-hairline)]/60 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {entry.label}
                  </span>
                  <span
                    className={`truncate ${
                      entry.status === 'ok'
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}
                  >
                    {entry.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
