import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  getAppwriteConfig,
  makeDeterministicFileId,
  uploadImageFromCdnToAppwrite,
} from './appwrite';
import {
  readManifestFile,
  recordManifestEntry,
} from './appwrite-manifest-store';
import { getChapterPages, getMangaInfo, isValidMangaSlug } from './zettruyen';
import type {
  BackgroundSyncJob,
  BackgroundSyncLogItem,
} from './types';

const JOBS_FILE_PATH = path.resolve(process.cwd(), 'lib/sync-jobs.json');
const MAX_STORED_JOBS = 20;
const MAX_JOB_LOGS = 60;
const PAGE_CONCURRENCY = 8;

interface StoredJobState {
  jobs: BackgroundSyncJob[];
}

interface InternalSyncManager {
  initialized: boolean;
  jobs: BackgroundSyncJob[];
  queue: string[];
  activeJobId: string | null;
  cancelRequested: Set<string>;
  skipSets: Map<string, Set<number>>;
  persistChain: Promise<void>;
}

declare global {
  var __thuQuanSyncManager: InternalSyncManager | undefined;
}

function getManager(): InternalSyncManager {
  if (!globalThis.__thuQuanSyncManager) {
    globalThis.__thuQuanSyncManager = {
      initialized: false,
      jobs: [],
      queue: [],
      activeJobId: null,
      cancelRequested: new Set<string>(),
      skipSets: new Map<string, Set<number>>(),
      persistChain: Promise.resolve(),
    };
  }
  return globalThis.__thuQuanSyncManager;
}

async function ensureInitialized(mgr: InternalSyncManager): Promise<void> {
  if (mgr.initialized) return;
  mgr.initialized = true;
  try {
    const raw = await fs.readFile(JOBS_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredJobState>;
    if (Array.isArray(parsed.jobs)) {
      const now = new Date().toISOString();
      mgr.jobs = parsed.jobs.slice(0, MAX_STORED_JOBS).map((job) => {
        if (job.status === 'running' || job.status === 'queued') {
          return {
            ...job,
            status: 'cancelled',
            currentLabel: null,
            finishedAt: job.finishedAt ?? now,
            updatedAt: now,
            error: 'Tiến trình bị gián đoạn khi máy chủ khởi động lại.',
          };
        }
        return job;
      });
    }
  } catch {
    mgr.jobs = [];
  }
}

function persistJobs(mgr: InternalSyncManager): void {
  const snapshot: StoredJobState = {
    jobs: mgr.jobs.slice(0, MAX_STORED_JOBS),
  };
  mgr.persistChain = mgr.persistChain
    .then(async () => {
      await fs.writeFile(
        JOBS_FILE_PATH,
        `${JSON.stringify(snapshot, null, 2)}\n`,
        'utf8'
      );
    })
    .catch(() => {
      // Non-fatal on read-only filesystems
    });
}

function appendJobLog(
  job: BackgroundSyncJob,
  entry: Omit<BackgroundSyncLogItem, 'id' | 'timestamp'>
): void {
  const item: BackgroundSyncLogItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  job.logs = [item, ...job.logs].slice(0, MAX_JOB_LOGS);
  job.updatedAt = item.timestamp;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

async function runSingleJob(mgr: InternalSyncManager, job: BackgroundSyncJob): Promise<void> {
  const cfg = getAppwriteConfig();
  if (!cfg.apiKey || !cfg.projectId || !cfg.bucketId) {
    job.status = 'failed';
    job.error = 'Thiếu cấu hình Appwrite trên máy chủ (APP_WRITE_API_KEY hoặc APPWRITE_PROJECT_ID).';
    job.finishedAt = new Date().toISOString();
    job.updatedAt = job.finishedAt;
    persistJobs(mgr);
    return;
  }

  job.status = 'running';
  job.startedAt = new Date().toISOString();
  job.updatedAt = job.startedAt;
  job.currentLabel = 'Đang lấy danh sách chương...';
  persistJobs(mgr);

  try {
    const manga = await getMangaInfo(job.slug);
    job.mangaTitle = manga.title || job.mangaTitle;

    const liveManifest = await readManifestFile();
    const existingManifestEntry = liveManifest.mangas[job.slug];
    const manifestChapterSet = new Set<number>();
    if (existingManifestEntry?.chapters) {
      for (const [k, ids] of Object.entries(existingManifestEntry.chapters)) {
        if (Array.isArray(ids) && ids.length > 0) {
          const n = Number(k);
          if (Number.isFinite(n)) manifestChapterSet.add(n);
        }
      }
    }

    const clientSkipSet = mgr.skipSets.get(job.id) ?? new Set<number>();

    // Determine chapter list
    const sortedChapters = [...manga.chapters].sort(
      (a, b) => a.chapterNum - b.chapterNum
    );

    const minCh = job.fromChapter ?? -Infinity;
    const maxCh = job.toChapter ?? Infinity;

    const inRangeChapters = sortedChapters.filter(
      (ch) => ch.chapterNum >= minCh && ch.chapterNum <= maxCh
    );

    const targets = inRangeChapters.filter((ch) => {
      if (!job.skipMirrored) return true;
      return !manifestChapterSet.has(ch.chapterNum) && !clientSkipSet.has(ch.chapterNum);
    });

    job.skippedTargets = inRangeChapters.length - targets.length;
    job.totalTargets = targets.length;
    job.updatedAt = new Date().toISOString();
    persistJobs(mgr);

    // 1. Sync cover first if requested and not yet mirrored
    const hasCover = Boolean(existingManifestEntry?.coverFileId);
    if (job.includeCover && (!job.skipMirrored || !hasCover) && manga.coverUrl) {
      if (mgr.cancelRequested.has(job.id)) {
        job.status = 'cancelled';
        job.currentLabel = null;
        job.finishedAt = new Date().toISOString();
        job.updatedAt = job.finishedAt;
        persistJobs(mgr);
        return;
      }

      job.currentLabel = `Ảnh bìa ${manga.title}`;
      persistJobs(mgr);
      try {
        const coverFileId = makeDeterministicFileId(job.slug, -1, 0);
        const uploadedCover = await uploadImageFromCdnToAppwrite({
          sourceUrl: manga.coverUrl,
          fileId: coverFileId,
          filename: `${job.slug}-cover.jpg`,
          cfg,
        });
        await recordManifestEntry({
          endpoint: cfg.endpoint,
          bucketId: cfg.bucketId,
          projectId: cfg.projectId,
          slug: job.slug,
          chapterNum: -1,
          fileIds: [uploadedCover.fileId],
        });
        appendJobLog(job, {
          label: 'Ảnh bìa',
          status: 'ok',
          detail: uploadedCover.skippedExisting
            ? 'Đã có sẵn trên Appwrite'
            : 'Đã tải lên Appwrite',
        });
      } catch (err) {
        appendJobLog(job, {
          label: 'Ảnh bìa',
          status: 'error',
          detail: err instanceof Error ? err.message : 'Lỗi tải ảnh bìa',
        });
      }
      persistJobs(mgr);
    }

    if (targets.length === 0) {
      appendJobLog(job, {
        label: 'Hoàn tất',
        status: 'ok',
        detail: 'Tất cả chương trong khoảng đã được lưu trên Appwrite.',
      });
      job.status = 'completed';
      job.currentLabel = null;
      job.finishedAt = new Date().toISOString();
      job.updatedAt = job.finishedAt;
      persistJobs(mgr);
      return;
    }

    // 2. Sync each target chapter sequentially with concurrency 8 per chapter + 1 chapter retry
    for (const ch of targets) {
      if (mgr.cancelRequested.has(job.id)) {
        job.status = 'cancelled';
        job.currentLabel = null;
        job.finishedAt = new Date().toISOString();
        job.updatedAt = job.finishedAt;
        appendJobLog(job, {
          label: 'Đã dừng',
          status: 'ok',
          detail: 'Người dùng đã dừng tiến trình đồng bộ ngầm.',
        });
        persistJobs(mgr);
        return;
      }

      job.currentLabel = ch.chapterName || `Chương ${ch.chapterNum}`;
      job.updatedAt = new Date().toISOString();
      persistJobs(mgr);

      let synced = false;
      let lastChapterError = '';

      for (let attempt = 1; attempt <= 2 && !synced; attempt++) {
        try {
          const chapterData = await getChapterPages(job.slug, String(ch.chapterNum));
          if (chapterData.pages.length === 0) {
            throw new Error(`Không tìm thấy ảnh cho Chương ${ch.chapterNum}.`);
          }

          const uploadedPages = await mapWithConcurrency(
            chapterData.pages,
            PAGE_CONCURRENCY,
            async (page) => {
              const fileId = makeDeterministicFileId(
                job.slug,
                ch.chapterNum,
                page.index
              );
              return uploadImageFromCdnToAppwrite({
                sourceUrl: page.url,
                fileId,
                filename: `${job.slug}-ch${ch.chapterNum}-p${page.index}.jpg`,
                cfg,
              });
            }
          );

          const fileIds = uploadedPages.map((p) => p.fileId).filter(Boolean);
          if (fileIds.length === 0 || fileIds.length !== chapterData.pages.length) {
            throw new Error(
              `Chỉ tải được ${fileIds.length}/${chapterData.pages.length} ảnh.`
            );
          }

          const uploadedCount = uploadedPages.filter((p) => !p.skippedExisting).length;
          const skippedCount = uploadedPages.length - uploadedCount;

          await recordManifestEntry({
            endpoint: cfg.endpoint,
            bucketId: cfg.bucketId,
            projectId: cfg.projectId,
            slug: job.slug,
            chapterNum: ch.chapterNum,
            fileIds,
          });

          job.completedTargets += 1;
          appendJobLog(job, {
            label: ch.chapterName || `Chương ${ch.chapterNum}`,
            status: 'ok',
            detail: `${fileIds.length} ảnh (mới ${uploadedCount}, có sẵn ${skippedCount})`,
          });
          synced = true;
        } catch (err) {
          lastChapterError =
            err instanceof Error ? err.message : 'Lỗi không xác định khi tải chương.';
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200));
          }
        }
      }

      if (!synced) {
        job.failedTargets += 1;
        appendJobLog(job, {
          label: ch.chapterName || `Chương ${ch.chapterNum}`,
          status: 'error',
          detail: lastChapterError || 'Không thể tải chương sau 2 lần thử.',
        });
      }

      job.updatedAt = new Date().toISOString();
      persistJobs(mgr);
    }

    job.status = 'completed';
    job.currentLabel = null;
    job.finishedAt = new Date().toISOString();
    job.updatedAt = job.finishedAt;
    persistJobs(mgr);
  } catch (err) {
    job.status = 'failed';
    job.currentLabel = null;
    job.error =
      err instanceof Error
        ? err.message
        : 'Không thể khởi chạy đồng bộ truyện từ nguồn.';
    job.finishedAt = new Date().toISOString();
    job.updatedAt = job.finishedAt;
    persistJobs(mgr);
  } finally {
    mgr.skipSets.delete(job.id);
    mgr.cancelRequested.delete(job.id);
  }
}

function kickWorker(mgr: InternalSyncManager): void {
  if (mgr.activeJobId) return;
  const nextId = mgr.queue.shift();
  if (!nextId) return;

  const job = mgr.jobs.find((j) => j.id === nextId);
  if (!job || job.status !== 'queued') {
    kickWorker(mgr);
    return;
  }

  mgr.activeJobId = job.id;
  void runSingleJob(mgr, job).finally(() => {
    mgr.activeJobId = null;
    kickWorker(mgr);
  });
}

export async function listBackgroundJobs(): Promise<{
  jobs: BackgroundSyncJob[];
  activeJobId: string | null;
}> {
  const mgr = getManager();
  await ensureInitialized(mgr);
  return {
    jobs: mgr.jobs.map((j) => ({ ...j, logs: [...j.logs] })),
    activeJobId: mgr.activeJobId,
  };
}

export async function enqueueBackgroundSyncJob(params: {
  slug: string;
  mangaTitle?: string;
  fromChapter?: number | null;
  toChapter?: number | null;
  skipMirrored?: boolean;
  includeCover?: boolean;
  skipChapters?: number[];
}): Promise<{ job: BackgroundSyncJob; alreadyActive: boolean }> {
  const mgr = getManager();
  await ensureInitialized(mgr);

  const slug = params.slug.trim();
  if (!isValidMangaSlug(slug)) {
    throw new Error('Slug truyện không hợp lệ.');
  }

  // Deduplicate if an active job for this manga is already queued or running
  const existingActive = mgr.jobs.find(
    (j) => j.slug === slug && (j.status === 'queued' || j.status === 'running')
  );
  if (existingActive) {
    return { job: { ...existingActive, logs: [...existingActive.logs] }, alreadyActive: true };
  }

  const now = new Date().toISOString();
  const id = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const cleanFrom =
    typeof params.fromChapter === 'number' && Number.isFinite(params.fromChapter)
      ? Math.max(0, Math.min(100000, params.fromChapter))
      : null;
  const cleanTo =
    typeof params.toChapter === 'number' && Number.isFinite(params.toChapter)
      ? Math.max(0, Math.min(100000, params.toChapter))
      : null;

  const fromChapter =
    cleanFrom !== null && cleanTo !== null ? Math.min(cleanFrom, cleanTo) : cleanFrom;
  const toChapter =
    cleanFrom !== null && cleanTo !== null ? Math.max(cleanFrom, cleanTo) : cleanTo;

  const job: BackgroundSyncJob = {
    id,
    slug,
    mangaTitle: (params.mangaTitle ?? slug).trim().slice(0, 200) || slug,
    status: 'queued',
    fromChapter,
    toChapter,
    skipMirrored: params.skipMirrored !== false,
    includeCover: params.includeCover !== false,
    totalTargets: 0,
    completedTargets: 0,
    failedTargets: 0,
    skippedTargets: 0,
    currentLabel: 'Đang chờ trong hàng đợi...',
    error: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    updatedAt: now,
    logs: [],
  };

  if (Array.isArray(params.skipChapters) && params.skipChapters.length > 0) {
    const skipSet = new Set<number>();
    for (const n of params.skipChapters.slice(0, 5000)) {
      const num = Number(n);
      if (Number.isFinite(num) && num >= 0 && num <= 100000) {
        skipSet.add(num);
      }
    }
    mgr.skipSets.set(id, skipSet);
  }

  mgr.jobs = [job, ...mgr.jobs].slice(0, MAX_STORED_JOBS);
  mgr.queue.push(id);
  persistJobs(mgr);
  kickWorker(mgr);

  return { job: { ...job, logs: [] }, alreadyActive: false };
}

export async function cancelBackgroundSyncJob(
  jobId: string
): Promise<{ ok: boolean; job?: BackgroundSyncJob }> {
  const mgr = getManager();
  await ensureInitialized(mgr);

  const job = mgr.jobs.find((j) => j.id === jobId);
  if (!job) {
    return { ok: false };
  }

  if (job.status === 'queued') {
    mgr.queue = mgr.queue.filter((id) => id !== jobId);
    job.status = 'cancelled';
    job.currentLabel = null;
    job.finishedAt = new Date().toISOString();
    job.updatedAt = job.finishedAt;
    mgr.skipSets.delete(jobId);
    persistJobs(mgr);
    return { ok: true, job: { ...job, logs: [...job.logs] } };
  }

  if (job.status === 'running') {
    mgr.cancelRequested.add(jobId);
    job.currentLabel = 'Đang dừng sau chương hiện tại...';
    job.updatedAt = new Date().toISOString();
    persistJobs(mgr);
    return { ok: true, job: { ...job, logs: [...job.logs] } };
  }

  return { ok: true, job: { ...job, logs: [...job.logs] } };
}
