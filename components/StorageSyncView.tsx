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
  Server,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { auth, OWNER_EMAIL } from '@/lib/firebase';
import { useApp } from './AppProvider';
import {
  FEATURED_MANGA_SLUG,
  type AppwriteStatusResponse,
  type BackgroundSyncJob,
} from '@/lib/types';

interface MirrorLogEntry {
  id: string;
  label: string;
  status: 'ok' | 'error';
  detail: string;
}

function formatJobStatus(status: BackgroundSyncJob['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'running':
      return { label: 'Đang chạy ngầm', className: 'text-[var(--accent)]' };
    case 'queued':
      return { label: 'Trong hàng đợi', className: 'text-amber-300' };
    case 'completed':
      return { label: 'Hoàn tất', className: 'text-emerald-400' };
    case 'cancelled':
      return { label: 'Đã dừng', className: 'text-[var(--text-muted)]' };
    case 'failed':
      return { label: 'Lỗi', className: 'text-red-400' };
  }
}

export function StorageSyncView() {
  const {
    isOwner,
    mangaCache,
    loadManga,
    loadingSlugs,
    mangaErrors,
    mirroredChapters,
    sharedMirrors,
    liveManifest,
    allowedUsers,
    addAllowedEmail,
    removeAllowedEmail,
    refreshLiveManifest,
    syncMirrorsToCloud,
    getMirroredChaptersSet,
    getMirroredCoverUrl,
    recordMirroredManifest,
  } = useApp();

  const [status, setStatus] = useState<AppwriteStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [selectedSlug, setSelectedSlug] = useState(FEATURED_MANGA_SLUG);
  const [customSlugInput, setCustomSlugInput] = useState('');

  const [rangeOverride, setRangeOverride] = useState<{
    slug: string;
    from: number;
    to: number;
  } | null>(null);
  const [skipMirrored, setSkipMirrored] = useState(true);

  // Foreground (browser) sync state
  const [syncing, setSyncing] = useState(false);
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [logs, setLogs] = useState<MirrorLogEntry[]>([]);
  const abortRef = useRef(false);

  // Server-side background sync jobs state
  const [jobs, setJobs] = useState<BackgroundSyncJob[]>([]);
  const [startingBgJob, setStartingBgJob] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);
  const prevActiveCountRef = useRef(0);

  // Cloud Firestore catalog sync state
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudSyncMsg, setCloudSyncMsg] = useState<string | null>(null);

  // Multi-account allowlist management state
  const [newEmail, setNewEmail] = useState('');
  const [newNote, setNewNote] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [accountMsg, setAccountMsg] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const selectedManga = mangaCache[selectedSlug] ?? null;
  const loadingSelected = Boolean(loadingSlugs[selectedSlug]);
  const selectedError = mangaErrors[selectedSlug] ?? null;

  const knownMangas = useMemo(() => {
    const map = new Map<string, string>();
    map.set(FEATURED_MANGA_SLUG, 'Thiên Đạo Đồ Thư Quán');
    for (const [slug, info] of Object.entries(mangaCache)) {
      map.set(slug, info.title || slug);
    }
    for (const rec of mirroredChapters) {
      if (!map.has(rec.mangaSlug)) map.set(rec.mangaSlug, rec.mangaSlug);
    }
    for (const rec of sharedMirrors) {
      if (!map.has(rec.mangaSlug)) map.set(rec.mangaSlug, rec.mangaSlug);
    }
    if (liveManifest?.mangas) {
      for (const slug of Object.keys(liveManifest.mangas)) {
        if (!map.has(slug)) map.set(slug, slug);
      }
    }
    for (const job of jobs) {
      map.set(job.slug, job.mangaTitle || map.get(job.slug) || job.slug);
    }
    return Array.from(map.entries()).map(([slug, title]) => ({ slug, title }));
  }, [mangaCache, mirroredChapters, sharedMirrors, liveManifest, jobs]);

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

  const fetchBackgroundJobs = useCallback(async () => {
    if (!isOwner || !auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/storage/jobs', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: BackgroundSyncJob[] };
      const list = Array.isArray(data.jobs) ? data.jobs : [];
      setJobs(list);

      const activeNow = list.filter(
        (j) => j.status === 'running' || j.status === 'queued'
      ).length;
      if (prevActiveCountRef.current > 0 && activeNow < prevActiveCountRef.current) {
        await refreshLiveManifest();
        void syncMirrorsToCloud();
      }
      prevActiveCountRef.current = activeNow;
    } catch {
      // ignore transient errors
    }
  }, [isOwner, refreshLiveManifest, syncMirrorsToCloud]);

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
        const list = Array.isArray(data.jobs) ? data.jobs : [];
        setJobs(list);
        prevActiveCountRef.current = list.filter(
          (j) => j.status === 'running' || j.status === 'queued'
        ).length;
      } catch {
        // ignore
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [isOwner]);

  const hasActiveBgJobs = useMemo(
    () => jobs.some((j) => j.status === 'running' || j.status === 'queued'),
    [jobs]
  );

  useEffect(() => {
    if (!isOwner || !hasActiveBgJobs) return;
    const timer = setInterval(() => {
      void fetchBackgroundJobs();
      void refreshLiveManifest();
    }, 3000);
    return () => clearInterval(timer);
  }, [isOwner, hasActiveBgJobs, fetchBackgroundJobs, refreshLiveManifest]);

  useEffect(() => {
    if (!selectedManga && !selectedError) {
      void loadManga(selectedSlug);
    }
  }, [selectedSlug, selectedManga, selectedError, loadManga]);

  const defaultRange = useMemo(() => {
    if (!selectedManga || selectedManga.chapters.length === 0) {
      return {
        min: 1,
        max: selectedSlug === FEATURED_MANGA_SLUG ? 322 : 50,
      };
    }
    return {
      min: Math.min(...selectedManga.chapters.map((c) => c.chapterNum)),
      max: Math.max(...selectedManga.chapters.map((c) => c.chapterNum)),
    };
  }, [selectedManga, selectedSlug]);

  const fromChapter =
    rangeOverride?.slug === selectedSlug ? rangeOverride.from : defaultRange.min;
  const toChapter =
    rangeOverride?.slug === selectedSlug ? rangeOverride.to : defaultRange.max;

  const mirroredSet = getMirroredChaptersSet(selectedSlug);
  const hasMirroredCover = Boolean(getMirroredCoverUrl(selectedSlug));
  const totalChapters =
    selectedManga?.totalChapters ??
    (selectedSlug === FEATURED_MANGA_SLUG ? 321 : 0);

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

      let lastErr: Error = new Error('Lỗi đồng bộ không xác định.');
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const idToken = await currentUser.getIdToken();
          const res = await fetch('/api/storage/mirror', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(payload),
          });

          const rawText = await res.text();
          let body: {
            error?: string;
            slug?: string;
            chapterNum?: number;
            bucketId?: string;
            projectId?: string;
            endpoint?: string;
            fileIds?: string[];
            uploadedCount?: number;
            skippedCount?: number;
          } = {};

          try {
            body = rawText ? (JSON.parse(rawText) as typeof body) : {};
          } catch {
            throw new Error(
              `Máy chủ phản hồi không hợp lệ (HTTP ${res.status}) — có thể đã quá thời gian chờ.`
            );
          }

          if (!res.ok) {
            throw new Error(body.error || `Lỗi đồng bộ (HTTP ${res.status})`);
          }

          if (
            !body.bucketId ||
            !body.projectId ||
            !body.endpoint ||
            !Array.isArray(body.fileIds) ||
            body.fileIds.length === 0
          ) {
            throw new Error(
              'Phản hồi đồng bộ trống (0 ảnh) — có thể máy chủ bị ngắt kết nối giữa chừng.'
            );
          }

          await recordMirroredManifest({
            mangaSlug: payload.slug,
            chapterNum:
              payload.type === 'cover' ? -1 : Number(payload.chapterNum ?? 0),
            bucketId: body.bucketId,
            projectId: body.projectId,
            endpoint: body.endpoint,
            fileIds: body.fileIds,
          });

          return {
            uploadedCount: body.uploadedCount ?? 0,
            skippedCount: body.skippedCount ?? 0,
            total: body.fileIds.length,
          };
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error('Lỗi đồng bộ ảnh.');
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200));
          }
        }
      }

      throw lastErr;
    },
    [recordMirroredManifest]
  );

  const handleMirrorCover = async () => {
    if (syncing || !selectedManga) return;
    setSyncing(true);
    setCurrentLabel(`Ảnh bìa ${selectedManga.title}`);
    setTotalCount(1);
    setDoneCount(0);
    try {
      const result = await mirrorSingleTarget({
        slug: selectedSlug,
        type: 'cover',
      });
      setDoneCount(1);
      appendLog({
        id: `cover-${Date.now()}`,
        label: `Ảnh bìa ${selectedManga.title}`,
        status: 'ok',
        detail:
          result.skippedCount > 0
            ? 'Đã có sẵn trên Appwrite zimg'
            : 'Đã tải lên Appwrite zimg',
      });
    } catch (err) {
      appendLog({
        id: `cover-err-${Date.now()}`,
        label: `Ảnh bìa ${selectedManga.title}`,
        status: 'error',
        detail: err instanceof Error ? err.message : 'Lỗi không xác định',
      });
    } finally {
      setSyncing(false);
      setCurrentLabel(null);
    }
  };

  const handleStartBatch = async (rangeStart: number, rangeEnd: number) => {
    if (syncing || !selectedManga) return;
    const minCh = Math.min(rangeStart, rangeEnd);
    const maxCh = Math.max(rangeStart, rangeEnd);

    const targets = selectedManga.chapters.filter((ch) => {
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

    if (!hasMirroredCover) {
      try {
        setCurrentLabel(`Ảnh bìa ${selectedManga.title}`);
        await mirrorSingleTarget({ slug: selectedSlug, type: 'cover' });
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
          slug: selectedSlug,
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

  const handleStartBackgroundJob = async (
    rangeStart: number | null,
    rangeEnd: number | null
  ) => {
    if (!auth.currentUser || startingBgJob) return;
    setStartingBgJob(true);
    setBgError(null);

    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/storage/jobs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          slug: selectedSlug,
          mangaTitle: selectedManga?.title ?? selectedSlug,
          fromChapter: rangeStart,
          toChapter: rangeEnd,
          skipMirrored,
          includeCover: true,
          skipChapters: skipMirrored ? Array.from(mirroredSet) : [],
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        alreadyActive?: boolean;
      };
      if (!res.ok) {
        throw new Error(body.error || `Không thể khởi chạy đồng bộ ngầm (HTTP ${res.status}).`);
      }

      await fetchBackgroundJobs();
    } catch (err) {
      setBgError(
        err instanceof Error ? err.message : 'Không thể tạo tiến trình đồng bộ ngầm.'
      );
    } finally {
      setStartingBgJob(false);
    }
  };

  const handleCancelBgJob = async (jobId: string) => {
    if (!auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      await fetch(`/api/storage/jobs?id=${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      await fetchBackgroundJobs();
    } catch {
      // ignore
    }
  };

  const handleSyncCloudCatalog = async () => {
    if (cloudSyncing) return;
    setCloudSyncing(true);
    setCloudSyncMsg('Đang kiểm tra và đồng bộ mục lục CDN lên Firestore...');
    try {
      const res = await syncMirrorsToCloud((done, total) => {
        if (total > 0) {
          setCloudSyncMsg(`Đang đồng bộ mục lục CDN lên Firestore (${done}/${total})...`);
        }
      });
      setCloudSyncMsg(
        res.synced > 0
          ? `Đã đồng bộ ${res.synced} mục lên Firestore và chia sẻ cho các tài khoản được phép.`
          : 'Tất cả chương đã đồng bộ đều đã có trên Firestore.'
      );
    } catch (err) {
      setCloudSyncMsg(
        err instanceof Error ? err.message : 'Không thể đồng bộ mục lục lên Firestore.'
      );
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleLoadCustomSlug = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customSlugInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\/[^/]+\/truyen-tranh\//, '')
      .replace(/\/.*$/, '')
      .replace(/[^a-z0-9-]/g, '');
    if (!cleaned) return;
    setSelectedSlug(cleaned);
    setCustomSlugInput('');
    void loadManga(cleaned);
  };

  const handleAddAllowedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEmail) return;
    setSavingEmail(true);
    setAccountMsg(null);
    try {
      await addAllowedEmail(newEmail, newNote);
      setNewEmail('');
      setNewNote('');
      setAccountMsg({
        type: 'ok',
        text: 'Đã cấp quyền đăng nhập cho tài khoản Google mới.',
      });
    } catch (err) {
      setAccountMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Không thể thêm tài khoản. Vui lòng kiểm tra lại email.',
      });
    } finally {
      setSavingEmail(false);
    }
  };

  const handleRemoveAllowedEmail = async (email: string) => {
    if (removingEmail) return;
    setRemovingEmail(email);
    setAccountMsg(null);
    try {
      await removeAllowedEmail(email);
      setAccountMsg({
        type: 'ok',
        text: `Đã thu hồi quyền đăng nhập của ${email}.`,
      });
    } catch (err) {
      setAccountMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể thu hồi quyền.',
      });
    } finally {
      setRemovingEmail(null);
    }
  };

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center max-w-lg mx-auto my-12 space-y-3">
        <Shield className="w-6 h-6 text-[var(--accent)] mx-auto" />
        <h2 className="font-editorial text-xl font-semibold">
          Khu vực dành riêng cho chủ sở hữu
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Chỉ tài khoản chủ sở hữu mới có quyền đồng bộ kho ảnh Appwrite và quản lý tài khoản đăng nhập.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div className="space-y-1">
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight">
            Kho lưu trữ CDN &amp; Tài khoản
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)]">
            Sao lưu ảnh truyện sang bucket công khai <span className="font-mono-num">zimg</span>, chạy đồng bộ ngầm trên máy chủ và quản lý tài khoản Google được phép đọc truyện
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void fetchStatus();
            void fetchBackgroundJobs();
            void refreshLiveManifest();
          }}
          className="self-start sm:self-auto min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Làm mới
        </button>
      </div>

      {/* Appwrite Connection Status Panel */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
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
              {status?.hasApiKey
                ? 'Đã cấu hình trên máy chủ'
                : 'Chưa thiết lập (chế độ chỉ đọc CDN công khai)'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 space-y-0.5">
            <p className="text-[var(--text-muted)] text-xs">Mục lục chia sẻ thành viên (Firestore)</p>
            <p className="font-mono-num text-[var(--text-primary)]">
              {sharedMirrors.length} mục đã chia sẻ · {mirroredChapters.length} mục cá nhân
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-[var(--text-muted)]">
            Đồng bộ mục lục từ máy chủ lên Firestore để bản web deploy và các tài khoản được cấp phép đều đọc ảnh từ Appwrite CDN.
          </p>
          <button
            type="button"
            disabled={cloudSyncing}
            onClick={() => void handleSyncCloudCatalog()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {cloudSyncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)]" />
            )}
            <span>Đồng bộ mục lục lên Firestore</span>
          </button>
        </div>

        {cloudSyncMsg && (
          <p className="text-xs text-[var(--text-secondary)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2">
            {cloudSyncMsg}
          </p>
        )}
      </section>

      {/* Multi-Manga Sync Control */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-6">
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-editorial text-xl font-semibold">
                {selectedManga?.title ?? selectedSlug}
              </h2>
              <p className="font-mono-num text-xs text-[var(--text-secondary)]">
                Đã lưu {mirroredSet.size} / {totalChapters || '?'} chương ({mirroredPercent}%) · Ảnh bìa:{' '}
                {hasMirroredCover ? 'Đã dùng Appwrite' : 'Chưa đồng bộ'}
              </p>
            </div>

            <button
              type="button"
              disabled={syncing || !status?.configured || !selectedManga}
              onClick={() => void handleMirrorCover()}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
            >
              {hasMirroredCover ? 'Cập nhật lại ảnh bìa' : 'Đồng bộ ảnh bìa'}
            </button>
          </div>

          {/* Manga Selector + Custom Slug Loader */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="space-y-1">
              <span className="block text-xs text-[var(--text-secondary)]">
                Chọn bộ truyện cần đồng bộ
              </span>
              <select
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              >
                {knownMangas.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>

            <form onSubmit={handleLoadCustomSlug} className="space-y-1">
              <span className="block text-xs text-[var(--text-secondary)]">
                Hoặc nhập slug / link ZetTruyen bất kỳ
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customSlugInput}
                  onChange={(e) => setCustomSlugInput(e.target.value)}
                  placeholder="vd: vo-luyen-dinh-phong"
                  className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer shrink-0"
                >
                  Tải
                </button>
              </div>
            </form>
          </div>

          {loadingSelected && !selectedManga && (
            <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              Đang tải thông tin truyện {selectedSlug}...
            </p>
          )}
          {selectedError && !selectedManga && (
            <p className="text-xs text-red-400">{selectedError}</p>
          )}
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
              min={0}
              max={100000}
              step="any"
              value={fromChapter}
              onChange={(e) =>
                setRangeOverride({
                  slug: selectedSlug,
                  from: Number(e.target.value) || 0,
                  to: toChapter,
                })
              }
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs text-[var(--text-secondary)]">
              Đến chương
            </span>
            <input
              type="number"
              min={0}
              max={100000}
              step="any"
              value={toChapter}
              onChange={(e) =>
                setRangeOverride({
                  slug: selectedSlug,
                  from: fromChapter,
                  to: Number(e.target.value) || 0,
                })
              }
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

        {bgError && (
          <p
            role="alert"
            className="text-xs text-red-400 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5"
          >
            {bgError}
          </p>
        )}

        {/* Action Buttons: Background Server Sync (Primary) + Foreground Browser Sync */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!status?.configured || startingBgJob}
            onClick={() =>
              void handleStartBackgroundJob(
                Math.min(fromChapter, toChapter),
                Math.max(fromChapter, toChapter)
              )
            }
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-45 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            {startingBgJob ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Server className="w-4 h-4" />
            )}
            <span>
              Đồng bộ ngầm Chương {Math.min(fromChapter, toChapter)} –{' '}
              {Math.max(fromChapter, toChapter)}
            </span>
          </button>

          <button
            type="button"
            disabled={!status?.configured || startingBgJob}
            onClick={() => void handleStartBackgroundJob(null, null)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            <Play className="w-4 h-4" />
            <span>Đồng bộ ngầm toàn bộ</span>
          </button>

          {!syncing ? (
            <button
              type="button"
              disabled={!status?.configured || !selectedManga}
              onClick={() => void handleStartBatch(fromChapter, toChapter)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs sm:text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
            >
              <CloudUpload className="w-4 h-4" />
              <span>Chạy trực tiếp trên tab này</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                abortRef.current = true;
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-red-400/50 bg-red-500/10 text-red-300 text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
              <span>Tạm dừng sau chương hiện tại</span>
            </button>
          )}
        </div>

        {/* Live Foreground Browser Sync Progress */}
        {syncing && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="flex items-center gap-2 text-[var(--text-primary)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                Đang tải lên (trình duyệt): {currentLabel}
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

        {/* Foreground Sync Activity History */}
        {logs.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Nhật ký đồng bộ trực tiếp phiên này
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

      {/* Server-Side Background Sync Queue & History */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">
              Tiến trình đồng bộ ngầm trên máy chủ
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            Đóng tab web vẫn tự chạy cho đến khi xong
          </span>
        </div>

        {jobs.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-6 text-center text-xs sm:text-sm text-[var(--text-muted)]">
            Chưa có tiến trình đồng bộ ngầm nào. Bạn có thể bấm nút &ldquo;Đồng bộ ngầm&rdquo; ở trên hoặc nút &ldquo;Lưu kho CDN&rdquo; ngay trong trang chi tiết của bất kỳ bộ truyện nào.
          </div>
        ) : (
          <div className="space-y-3">
            {jobs.slice(0, 6).map((job) => {
              const badge = formatJobStatus(job.status);
              const active = job.status === 'running' || job.status === 'queued';
              const processed = job.completedTargets + job.failedTargets;
              const pct =
                job.totalTargets > 0
                  ? Math.min(100, Math.round((processed / job.totalTargets) * 100))
                  : job.status === 'completed'
                  ? 100
                  : 0;

              return (
                <div
                  key={job.id}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {job.mangaTitle}
                        </span>
                        <span className={`text-xs font-medium ${badge.className}`}>
                          · {badge.label}
                        </span>
                      </div>
                      <p className="font-mono-num text-xs text-[var(--text-muted)]">
                        {job.fromChapter !== null && job.toChapter !== null
                          ? `Chương ${job.fromChapter}–${job.toChapter}`
                          : 'Toàn bộ truyện'}{' '}
                        · Xong {job.completedTargets}/{job.totalTargets}
                        {job.skippedTargets > 0 ? ` · Bỏ qua ${job.skippedTargets}` : ''}
                        {job.failedTargets > 0 ? ` · Lỗi ${job.failedTargets}` : ''}
                      </p>
                      {job.currentLabel && active && (
                        <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5 pt-0.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                          <span>{job.currentLabel}</span>
                        </p>
                      )}
                      {job.error && (
                        <p className="text-xs text-red-400 pt-0.5">{job.error}</p>
                      )}
                    </div>

                    {active && (
                      <button
                        type="button"
                        onClick={() => void handleCancelBgJob(job.id)}
                        className="min-h-[34px] px-3 py-1 rounded-lg border border-red-400/40 bg-red-500/10 text-xs font-medium text-red-300 flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>Dừng</span>
                      </button>
                    )}
                  </div>

                  {active && (
                    <div className="h-1.5 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  )}

                  {job.logs.length > 0 && (
                    <div className="max-h-36 overflow-y-auto divide-y divide-[var(--border-hairline)]/50 rounded-lg border border-[var(--border-hairline)]/70 bg-[var(--bg-surface)]">
                      {job.logs.slice(0, 12).map((entry) => (
                        <div
                          key={entry.id}
                          className="px-3 py-1.5 flex items-center justify-between gap-3 text-[11px]"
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
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Multi-Account Access Control (Allowlist) */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">
              Quản lý tài khoản được phép đăng nhập
            </h2>
          </div>
          <span className="font-mono-num text-xs text-[var(--text-muted)]">
            {allowedUsers.length + 1} tài khoản
          </span>
        </div>

        <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
          Thêm địa chỉ Gmail của người bạn muốn cho phép vào đọc truyện. Mỗi tài khoản đăng nhập bằng Google sẽ có lịch sử đọc, đánh dấu trang và giao diện riêng biệt, tự động đọc ảnh từ kho CDN Appwrite và không nhìn thấy khu vực quản trị Kho CDN.
        </p>

        <form
          onSubmit={(e) => void handleAddAllowedEmail(e)}
          className="grid grid-cols-1 sm:grid-cols-[1fr_200px_auto] gap-2.5 items-end"
        >
          <label className="space-y-1">
            <span className="block text-xs text-[var(--text-secondary)]">
              Email Google được phép
            </span>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="vd: banbe@gmail.com"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-xs text-[var(--text-secondary)]">
              Ghi chú (tùy chọn)
            </span>
            <input
              type="text"
              maxLength={120}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="vd: Điện thoại phụ"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <button
            type="submit"
            disabled={savingEmail || !newEmail.trim()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-45 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {savingEmail ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            <span>Thêm tài khoản</span>
          </button>
        </form>

        {accountMsg && (
          <p
            role="status"
            className={`text-xs rounded-xl border px-3.5 py-2 ${
              accountMsg.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/30 bg-red-500/10 text-red-300'
            }`}
          >
            {accountMsg.text}
          </p>
        )}

        <div className="divide-y divide-[var(--border-hairline)]/60 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          {/* Owner Row */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                {OWNER_EMAIL}
              </p>
              <p className="text-xs text-[var(--accent)]">
                Chủ sở hữu · Toàn quyền đọc truyện, đồng bộ CDN và quản lý tài khoản
              </p>
            </div>
          </div>

          {/* Added Reader Rows */}
          {allowedUsers.map((member) => (
            <div
              key={member.id}
              className="px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                  {member.email}
                </p>
                <p className="text-xs text-[var(--text-muted)] truncate">
                  Thành viên đọc truyện
                  {member.note ? ` · ${member.note}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={removingEmail === member.email}
                onClick={() => void handleRemoveAllowedEmail(member.email)}
                className="min-h-[34px] px-3 py-1 rounded-lg border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:text-red-400 hover:border-red-400/50 flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Thu hồi</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
