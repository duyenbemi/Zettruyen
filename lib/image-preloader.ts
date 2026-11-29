export interface PreloadablePage {
  primaryUrl: string;
  fallbackUrl?: string;
  proxyUrl?: string;
}

const preloadedUrls = new Set<string>();
const inFlightUrls = new Set<string>();
const MAX_TRACKED_URLS = 400;

function trimTrackedCache() {
  if (preloadedUrls.size <= MAX_TRACKED_URLS) return;
  const iterator = preloadedUrls.values();
  while (preloadedUrls.size > MAX_TRACKED_URLS / 2) {
    const oldest = iterator.next().value;
    if (!oldest) break;
    preloadedUrls.delete(oldest);
  }
}

function loadSingleUrl(url: string): Promise<boolean> {
  if (typeof window === 'undefined' || !url) {
    return Promise.resolve(false);
  }
  if (preloadedUrls.has(url)) {
    return Promise.resolve(true);
  }
  if (inFlightUrls.has(url)) {
    return Promise.resolve(false);
  }

  inFlightUrls.add(url);

  return new Promise<boolean>((resolve) => {
    const img = new window.Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';

    img.onload = () => {
      inFlightUrls.delete(url);
      preloadedUrls.add(url);
      trimTrackedCache();
      resolve(true);
    };

    img.onerror = () => {
      inFlightUrls.delete(url);
      resolve(false);
    };

    img.src = url;
  });
}

/**
 * Preloads a page image trying primaryUrl first, falling back to fallbackUrl/proxyUrl
 * if the primary CDN request fails so the browser cache stays warm for seamless reading.
 */
export async function preloadPageImage(page: PreloadablePage): Promise<boolean> {
  const candidates = [
    page.primaryUrl,
    ...(page.fallbackUrl && page.fallbackUrl !== page.primaryUrl
      ? [page.fallbackUrl]
      : []),
    ...(page.proxyUrl ? [page.proxyUrl] : []),
  ].filter(Boolean);

  for (const url of candidates) {
    if (preloadedUrls.has(url)) return true;
    const ok = await loadSingleUrl(url);
    if (ok) return true;
  }
  return false;
}

/**
 * Preloads the next `lookahead` images after `currentIndex` in the current chapter.
 */
export function preloadNextImages(
  pages: PreloadablePage[],
  currentIndex: number,
  lookahead = 3
): void {
  if (typeof window === 'undefined' || pages.length === 0) return;
  const start = Math.max(0, currentIndex + 1);
  const end = Math.min(pages.length, start + lookahead);

  for (let i = start; i < end; i += 1) {
    const page = pages[i];
    if (page) {
      void preloadPageImage(page);
    }
  }
}

export function isImagePreloaded(url: string): boolean {
  return preloadedUrls.has(url);
}
