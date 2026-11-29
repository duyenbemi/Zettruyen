export interface PreloadablePage {
  primaryUrl: string;
  fallbackUrl?: string;
  proxyUrl?: string;
}

/**
 * 0 = CRITICAL (current page + immediate next 5 pages)
 * 1 = HIGH     (next 6..18/20 pages in current chapter)
 * 2 = NORMAL   (extended lookahead & next chapter initial 20..25 pages at >= 60%)
 * 3 = IDLE     (remaining pages in vertical/short chapter & remaining next chapter at >= 90%)
 */
export type PreloadPriority = 0 | 1 | 2 | 3;

export interface DeviceBudget {
  isMobile: boolean;
  constrained: boolean;
  immediateLookahead: number;
  maxChapterLookahead: number;
  nextChapterInitialPages: number;
  concurrency: number;
  allowBackgroundFullChapter: boolean;
  allowNextChapterPreload: boolean;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface BatteryManagerLike {
  charging: boolean;
  level: number;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithHints extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
  getBattery?: () => Promise<BatteryManagerLike>;
}


interface PreloadTask {
  key: string;
  page: PreloadablePage;
  priority: PreloadPriority;
  sequence: number;
  generation: number;
  decode: boolean;
  pageIndex?: number;
  scope: 'current' | 'next';
}

const MAX_TRACKED_URLS = 500;
const TRIM_TARGET_URLS = 400;
const MAX_DECODED_HOT_IMAGES = 44;
const REQUEST_TIMEOUT_MS = 12_000;
const RETRY_DELAY_MS = 350;

// Bounded LRU-like maps (insertion order = recency)
const loadedUrls = new Map<string, number>();
const winningCandidateByPrimary = new Map<string, string>();
const decodedHotImages = new Map<string, HTMLImageElement>();

const inFlightKeys = new Set<string>();
const pendingTasks = new Map<string, PreloadTask>();

let activeRequests = 0;
let activeSessionKey = '';
let sessionGeneration = 0;
let idleScheduled = false;
let envInitialized = false;
let isLowBattery = false;

function getNetworkConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as NavigatorWithHints;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
}

export function initPreloaderEnvironment(): void {
  if (envInitialized || typeof window === 'undefined') return;
  envInitialized = true;

  const nav = navigator as NavigatorWithHints;
  if (typeof nav.getBattery === 'function') {
    nav
      .getBattery()
      .then((battery) => {
        const syncBattery = () => {
          isLowBattery = !battery.charging && battery.level <= 0.2;
        };
        syncBattery();
        battery.addEventListener?.('levelchange', syncBattery);
        battery.addEventListener?.('chargingchange', syncBattery);
      })
      .catch(() => {
        // Battery API unavailable or blocked
      });
  }
}

export function getDeviceBudget(): DeviceBudget {
  if (typeof window === 'undefined') {
    return {
      isMobile: false,
      constrained: false,
      immediateLookahead: 20,
      maxChapterLookahead: 30,
      nextChapterInitialPages: 25,
      concurrency: 10,
      allowBackgroundFullChapter: true,
      allowNextChapterPreload: true,
    };
  }

  initPreloaderEnvironment();

  const isMobile =
    window.matchMedia('(max-width: 768px)').matches ||
    window.matchMedia('(pointer: coarse)').matches;

  const conn = getNetworkConnection();
  const saveData = Boolean(conn?.saveData);
  const effectiveType = (conn?.effectiveType ?? '').toLowerCase();
  const slowNetwork =
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    effectiveType === '3g';

  const constrained = saveData || slowNetwork || isLowBattery;

  if (constrained) {
    // Respect Save-Data, 2G/3G, or low battery: keep minimal lookahead only
    return {
      isMobile,
      constrained: true,
      immediateLookahead: 3,
      maxChapterLookahead: 4,
      nextChapterInitialPages: 0,
      concurrency: 2,
      allowBackgroundFullChapter: false,
      allowNextChapterPreload: false,
    };
  }

  if (isMobile) {
    return {
      isMobile: true,
      constrained: false,
      immediateLookahead: 18,
      maxChapterLookahead: 24,
      nextChapterInitialPages: 20,
      concurrency: 6,
      allowBackgroundFullChapter: true,
      allowNextChapterPreload: true,
    };
  }

  return {
    isMobile: false,
    constrained: false,
    immediateLookahead: 20,
    maxChapterLookahead: 30,
    nextChapterInitialPages: 25,
    concurrency: 10,
    allowBackgroundFullChapter: true,
    allowNextChapterPreload: true,
  };
}

function touchLoadedUrl(url: string): void {
  if (loadedUrls.has(url)) {
    loadedUrls.delete(url);
  }
  loadedUrls.set(url, Date.now());
  if (loadedUrls.size > MAX_TRACKED_URLS) {
    const keys = loadedUrls.keys();
    while (loadedUrls.size > TRIM_TARGET_URLS) {
      const oldest = keys.next().value;
      if (!oldest) break;
      loadedUrls.delete(oldest);
      decodedHotImages.delete(oldest);
    }
  }
}

function recordWinningCandidate(primaryUrl: string, winnerUrl: string): void {
  if (winningCandidateByPrimary.has(primaryUrl)) {
    winningCandidateByPrimary.delete(primaryUrl);
  }
  winningCandidateByPrimary.set(primaryUrl, winnerUrl);
  if (winningCandidateByPrimary.size > MAX_TRACKED_URLS) {
    const keys = winningCandidateByPrimary.keys();
    while (winningCandidateByPrimary.size > TRIM_TARGET_URLS) {
      const oldest = keys.next().value;
      if (!oldest) break;
      winningCandidateByPrimary.delete(oldest);
    }
  }
}

function cacheDecodedImage(url: string, img: HTMLImageElement): void {
  if (decodedHotImages.has(url)) {
    decodedHotImages.delete(url);
  }
  decodedHotImages.set(url, img);
  if (decodedHotImages.size > MAX_DECODED_HOT_IMAGES) {
    const keys = decodedHotImages.keys();
    while (decodedHotImages.size > MAX_DECODED_HOT_IMAGES) {
      const oldest = keys.next().value;
      if (!oldest) break;
      decodedHotImages.delete(oldest);
    }
  }
}

function getCandidates(page: PreloadablePage): string[] {
  return [
    page.primaryUrl,
    ...(page.fallbackUrl && page.fallbackUrl !== page.primaryUrl
      ? [page.fallbackUrl]
      : []),
    ...(page.proxyUrl ? [page.proxyUrl] : []),
  ].filter(Boolean);
}

function loadSingleUrl(
  url: string,
  priority: PreloadPriority,
  shouldDecode: boolean
): Promise<boolean> {
  if (typeof window === 'undefined' || !url) {
    return Promise.resolve(false);
  }

  if (loadedUrls.has(url) && (!shouldDecode || decodedHotImages.has(url))) {
    touchLoadedUrl(url);
    return Promise.resolve(true);
  }

  return new Promise<boolean>((resolve) => {
    const img = new window.Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';

    // Hint browser network scheduler when fetchPriority is supported
    const imgWithPriority = img as HTMLImageElement & {
      fetchPriority?: 'high' | 'low' | 'auto';
    };
    imgWithPriority.fetchPriority =
      priority === 0 ? 'high' : priority === 1 ? 'auto' : 'low';

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      if (!ok) {
        // Release stuck network connection on timeout/error
        img.src = '';
      }
      resolve(ok);
    };

    const timer = window.setTimeout(() => {
      finish(false);
    }, REQUEST_TIMEOUT_MS);

    img.onload = () => {
      touchLoadedUrl(url);
      if (shouldDecode && typeof img.decode === 'function') {
        img
          .decode()
          .then(() => {
            cacheDecodedImage(url, img);
            finish(true);
          })
          .catch(() => {
            // Decode can reject on certain valid formats/aborts; image is still in HTTP cache
            finish(true);
          });
      } else {
        if (shouldDecode) {
          cacheDecodedImage(url, img);
        }
        finish(true);
      }
    };

    img.onerror = () => {
      finish(false);
    };

    img.src = url;
  });
}

async function executePagePreload(task: PreloadTask): Promise<boolean> {
  const candidates = getCandidates(task.page);
  if (candidates.length === 0) return false;

  const existingWinner = winningCandidateByPrimary.get(task.page.primaryUrl);
  if (existingWinner && loadedUrls.has(existingWinner)) {
    if (!task.decode || decodedHotImages.has(existingWinner)) {
      touchLoadedUrl(existingWinner);
      return true;
    }
    const reDecoded = await loadSingleUrl(existingWinner, task.priority, true);
    if (reDecoded) return true;
  }

  for (let idx = 0; idx < candidates.length; idx += 1) {
    // Abort further fallbacks if chapter changed and this is low-priority work
    if (task.generation !== sessionGeneration && task.priority >= 2) {
      return false;
    }

    const url = candidates[idx];
    const ok = await loadSingleUrl(url, task.priority, task.decode);
    if (ok) {
      recordWinningCandidate(task.page.primaryUrl, url);
      return true;
    }

    // Retry primary CDN once after a brief backoff before falling back
    if (idx === 0 && task.generation === sessionGeneration) {
      await new Promise((r) => window.setTimeout(r, RETRY_DELAY_MS));
      const retryOk = await loadSingleUrl(url, task.priority, task.decode);
      if (retryOk) {
        recordWinningCandidate(task.page.primaryUrl, url);
        return true;
      }
    }
  }

  return false;
}

function pickNextTask(): PreloadTask | null {
  let best: PreloadTask | null = null;
  for (const task of pendingTasks.values()) {
    if (task.generation !== sessionGeneration) {
      pendingTasks.delete(task.key);
      continue;
    }
    if (
      !best ||
      task.priority < best.priority ||
      (task.priority === best.priority && task.sequence < best.sequence)
    ) {
      best = task;
    }
  }
  return best;
}

function pumpQueue(fromIdle = false): void {
  if (typeof window === 'undefined') return;
  const budget = getDeviceBudget();

  while (activeRequests < budget.concurrency) {
    const next = pickNextTask();
    if (!next) return;

    // Defer Priority 3 (IDLE) background tasks so scrolling & UI stay silky smooth
    if (next.priority === 3 && !fromIdle) {
      if (!idleScheduled) {
        idleScheduled = true;
        const runIdle = () => {
          idleScheduled = false;
          pumpQueue(true);
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(runIdle, { timeout: 1500 });
        } else {
          window.setTimeout(runIdle, 180);
        }
      }
      return;
    }

    pendingTasks.delete(next.key);
    if (inFlightKeys.has(next.key)) continue;

    inFlightKeys.add(next.key);
    activeRequests += 1;

    void executePagePreload(next).finally(() => {
      inFlightKeys.delete(next.key);
      activeRequests = Math.max(0, activeRequests - 1);
      pumpQueue(false);
    });
  }
}

function enqueueTask(task: Omit<PreloadTask, 'generation'>): void {
  if (typeof window === 'undefined' || !task.key) return;

  const existingWinner = winningCandidateByPrimary.get(task.key);
  if (
    existingWinner &&
    loadedUrls.has(existingWinner) &&
    (!task.decode || decodedHotImages.has(existingWinner))
  ) {
    touchLoadedUrl(existingWinner);
    return;
  }

  if (inFlightKeys.has(task.key)) return;

  const existing = pendingTasks.get(task.key);
  if (existing && existing.generation === sessionGeneration) {
    // Upgrade priority/decode if user moved closer to this page
    if (task.priority < existing.priority) {
      existing.priority = task.priority;
      existing.sequence = task.sequence;
    }
    if (task.decode && !existing.decode) {
      existing.decode = true;
    }
    return;
  }

  pendingTasks.set(task.key, {
    ...task,
    generation: sessionGeneration,
  });
}

/**
 * Starts a fresh preload session when switching chapters so stale queued work
 * from the previous chapter never starves the new chapter's immediate pages.
 */
export function beginChapterPreloadSession(sessionKey: string): void {
  if (activeSessionKey === sessionKey) return;
  activeSessionKey = sessionKey;
  sessionGeneration += 1;
  pendingTasks.clear();
}

/**
 * Orchestrates adaptive, priority-based preloading for the current chapter:
 * - Immediate 0..5 pages: Priority 0 (critical + decode)
 * - Next 6..18/20 pages:  Priority 1 (high + decode)
 * - Up to 24/30 pages:    Priority 2 (normal HTTP cache)
 * - Remaining pages:      Priority 3 (idle HTTP cache, only in vertical mode or short chapters)
 */
export function scheduleCurrentChapterPreload(params: {
  pages: PreloadablePage[];
  currentIndex: number;
  readingMode: 'vertical' | 'paged';
}): void {
  if (typeof window === 'undefined' || params.pages.length === 0) return;

  const { pages, currentIndex, readingMode } = params;
  const budget = getDeviceBudget();

  // Drop pending current-chapter tasks far behind the user when they skip/scroll rapidly
  for (const [key, task] of pendingTasks.entries()) {
    if (
      task.scope === 'current' &&
      typeof task.pageIndex === 'number' &&
      task.pageIndex < currentIndex - 1
    ) {
      pendingTasks.delete(key);
    }
  }

  const criticalEnd = Math.min(pages.length, currentIndex + 6);
  const immediateEnd = Math.min(
    pages.length,
    currentIndex + 1 + budget.immediateLookahead
  );
  const extendedEnd = Math.min(
    pages.length,
    currentIndex + 1 + budget.maxChapterLookahead
  );

  // P0: Current page + immediate 5 pages ahead (decoded for instant frame paint)
  for (let i = Math.max(0, currentIndex); i < criticalEnd; i += 1) {
    const page = pages[i];
    if (!page?.primaryUrl) continue;
    enqueueTask({
      key: page.primaryUrl,
      page,
      priority: 0,
      sequence: i,
      decode: true,
      pageIndex: i,
      scope: 'current',
    });
  }

  // P1: Next 6..18/20 pages ahead (keeps fast scrolling/flipping completely seamless)
  for (let i = criticalEnd; i < immediateEnd; i += 1) {
    const page = pages[i];
    if (!page?.primaryUrl) continue;
    enqueueTask({
      key: page.primaryUrl,
      page,
      priority: 1,
      sequence: i,
      decode: i < currentIndex + 12,
      pageIndex: i,
      scope: 'current',
    });
  }

  // P2: Extended window up to device cap (24 mobile / 30 desktop) in HTTP cache
  for (let i = immediateEnd; i < extendedEnd; i += 1) {
    const page = pages[i];
    if (!page?.primaryUrl) continue;
    enqueueTask({
      key: page.primaryUrl,
      page,
      priority: 2,
      sequence: i,
      decode: false,
      pageIndex: i,
      scope: 'current',
    });
  }

  // P3: Background full-chapter HTTP cache warming ONLY in vertical mode or short chapters (<= 25 pages)
  const isShortChapter = pages.length <= 25;
  if (
    budget.allowBackgroundFullChapter &&
    (readingMode === 'vertical' || isShortChapter)
  ) {
    for (let i = extendedEnd; i < pages.length; i += 1) {
      const page = pages[i];
      if (!page?.primaryUrl) continue;
      enqueueTask({
        key: page.primaryUrl,
        page,
        priority: 3,
        sequence: i,
        decode: false,
        pageIndex: i,
        scope: 'current',
      });
    }
  }

  pumpQueue(false);
}

/**
 * Progressive next-chapter image preloading (decoupled from page-list fetching):
 * - >= 60%: preload first 20 (mobile) / 25 (desktop) pages, scaling up with progress
 * - >= 90%: preload the rest of the next chapter at IDLE priority when device allows
 * - Save-Data / 2G / 3G / low battery: skips next-chapter image preloading cleanly
 */
export function scheduleNextChapterPreload(params: {
  pages: PreloadablePage[];
  progress: number;
}): void {
  if (typeof window === 'undefined' || params.pages.length === 0) return;

  const budget = getDeviceBudget();
  if (!budget.allowNextChapterPreload || params.progress < 0.6) return;

  const { pages, progress } = params;
  const baseCount = budget.nextChapterInitialPages;

  // Scale progressively between 60% and 90%, then full chapter at >= 90%
  let targetCount: number;
  if (progress >= 0.9) {
    targetCount = pages.length;
  } else {
    const ratio = Math.min(1, Math.max(0, (progress - 0.6) / 0.3));
    const extra = Math.round(ratio * 15);
    targetCount = Math.min(pages.length, baseCount + extra);
  }

  for (let i = 0; i < targetCount; i += 1) {
    const page = pages[i];
    if (!page?.primaryUrl) continue;
    const isInitialWave = i < baseCount;
    enqueueTask({
      key: page.primaryUrl,
      page,
      priority: isInitialWave ? 2 : 3,
      sequence: 10_000 + i,
      // Decode only the very first 6 pages of the next chapter so chapter transition is instant
      decode: i < 6,
      pageIndex: i,
      scope: 'next',
    });
  }

  pumpQueue(false);
}

/**
 * Backward-compatible helper to warm a small slice of pages directly.
 */
export function preloadNextImages(
  pages: PreloadablePage[],
  currentIndex: number,
  lookahead = 20
): void {
  if (typeof window === 'undefined' || pages.length === 0) return;
  const start = Math.max(0, currentIndex + 1);
  const end = Math.min(pages.length, start + lookahead);
  for (let i = start; i < end; i += 1) {
    const page = pages[i];
    if (!page?.primaryUrl) continue;
    enqueueTask({
      key: page.primaryUrl,
      page,
      priority: i < start + 5 ? 0 : 1,
      sequence: i,
      decode: i < start + 10,
      pageIndex: i,
      scope: 'current',
    });
  }
  pumpQueue(false);
}

export function isImagePreloaded(url: string): boolean {
  if (!url) return false;
  if (loadedUrls.has(url)) return true;
  const winner = winningCandidateByPrimary.get(url);
  return Boolean(winner && loadedUrls.has(winner));
}

export function getPreloadedWinningUrl(primaryUrl: string): string | null {
  if (!primaryUrl) return null;
  const winner = winningCandidateByPrimary.get(primaryUrl);
  if (winner && loadedUrls.has(winner)) return winner;
  if (loadedUrls.has(primaryUrl)) return primaryUrl;
  return null;
}
