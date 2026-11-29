import type {
  CatalogMangaItem,
  CatalogPageResponse,
  ChapterItem,
  ChapterPageItem,
  ChapterPagesResponse,
  MangaInfo,
} from './types';

const UPSTREAM_ORIGIN = 'https://www.zettruyen6.com';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const SLUG_REGEX = /^[a-z0-9-]+$/;
const CHAPTER_PARAM_REGEX = /^(?:(?:chuong|chapter)-)?[0-9]+(?:\.[0-9]+)?$/i;
const CDN_HOST_REGEX = /^cdn\d*\.zetimage\.com$/i;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const catalogCache = new Map<number, CacheEntry<CatalogPageResponse>>();
const searchCache = new Map<string, CacheEntry<CatalogMangaItem[]>>();
const mangaCache = new Map<string, CacheEntry<MangaInfo>>();
const chapterPagesCache = new Map<string, CacheEntry<ChapterPagesResponse>>();

const CATALOG_TTL_MS = 10 * 60 * 1000;
const SEARCH_TTL_MS = 5 * 60 * 1000;
const MANGA_TTL_MS = 15 * 60 * 1000;
const CHAPTER_TTL_MS = 30 * 60 * 1000;

export function isValidMangaSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= 120 && SLUG_REGEX.test(slug);
}

export function isValidChapterParam(chapter: string): boolean {
  return chapter.length > 0 && chapter.length <= 64 && CHAPTER_PARAM_REGEX.test(chapter);
}

export function isAllowedCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && CDN_HOST_REGEX.test(parsed.hostname);
  } catch {
    return false;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function parseCatalogCardsFromHtml(html: string): CatalogMangaItem[] {
  const items: CatalogMangaItem[] = [];
  const seen = new Set<string>();

  // Match comic card blocks linking to /truyen-tranh/{slug}
  const linkRegex = /<a\s+href="(?:https?:\/\/[^"]*)?\/truyen-tranh\/([a-z0-9-]+)"[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(html)) !== null) {
    const slug = match[1];
    if (!slug || seen.has(slug) || !isValidMangaSlug(slug)) continue;

    // Look ahead in the nearby card chunk (~1400 chars) for thumbnail, title, and latest chapter
    const chunk = html.slice(match.index, match.index + 1500);
    const imgMatch = chunk.match(
      /<img[^>]+src="(https?:\/\/cdn\d*\.zetimage\.com\/[^"]+)"[^>]*alt="([^"]*)"/i
    ) || chunk.match(
      /<img[^>]+alt="([^"]*)"[^>]*src="(https?:\/\/cdn\d*\.zetimage\.com\/[^"]+)"/i
    );

    let coverUrl = '';
    let altTitle = '';
    if (imgMatch) {
      if (imgMatch[1].startsWith('http')) {
        coverUrl = imgMatch[1];
        altTitle = imgMatch[2] ?? '';
      } else {
        altTitle = imgMatch[1] ?? '';
        coverUrl = imgMatch[2] ?? '';
      }
    }

    const h3Match = chunk.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const title = decodeHtmlEntities(
      (h3Match?.[1]?.replace(/<[^>]+>/g, '') || altTitle || slug).replace(/\s+/g, ' ').trim()
    );

    if (!coverUrl || !isAllowedCdnUrl(coverUrl) || !title) continue;

    const chapMatch = chunk.match(
      /\/truyen-tranh\/[a-z0-9-]+\/(?:chuong|chapter)-([0-9]+(?:\.[0-9]+)?)[^>]*>([\s\S]*?)<\/a>/i
    );
    const latestChapterNum = chapMatch?.[1] ? Number(chapMatch[1]) : null;
    const latestChapterName = chapMatch?.[2]
      ? decodeHtmlEntities(chapMatch[2].replace(/<[^>]+>/g, '').trim())
      : latestChapterNum !== null
      ? `Chương ${latestChapterNum}`
      : '';

    seen.add(slug);
    items.push({
      slug,
      title,
      coverUrl,
      latestChapterName,
      latestChapterNum:
        latestChapterNum !== null && Number.isFinite(latestChapterNum)
          ? latestChapterNum
          : null,
      genres: [],
    });
  }

  return items;
}

export async function getCatalogPage(page = 1): Promise<CatalogPageResponse> {
  const safePage = Math.max(1, Math.min(50, Math.floor(page)));
  const cached = catalogCache.get(safePage);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const url =
    safePage === 1 ? `${UPSTREAM_ORIGIN}/` : `${UPSTREAM_ORIGIN}/?page=${safePage}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    next: { revalidate: 600 },
  });

  if (!res.ok) {
    throw new Error(`Không thể tải danh sách truyện (HTTP ${res.status})`);
  }

  const html = await res.text();
  const items = parseCatalogCardsFromHtml(html);

  // Ensure featured manga Thiên Đạo Đồ Thư Quán is always discoverable on page 1
  if (
    safePage === 1 &&
    !items.some((item) => item.slug === 'thien-dao-do-thu-quan')
  ) {
    items.unshift({
      slug: 'thien-dao-do-thu-quan',
      title: 'Thiên Đạo Đồ Thư Quán',
      coverUrl: 'https://cdn3.zetimage.com/thumb/thien-dao-do-thu-quan.jpg',
      latestChapterName: 'Chương 322',
      latestChapterNum: 322,
      genres: ['Action', 'Manhua', 'Mystery', 'Truyện Màu'],
    });
  }

  const hasMore = html.includes(`page=${safePage + 1}`);
  const result: CatalogPageResponse = {
    page: safePage,
    hasMore,
    items,
  };

  catalogCache.set(safePage, { value: result, expiresAt: Date.now() + CATALOG_TTL_MS });
  return result;
}

interface RawQuickSearchItem {
  id?: number;
  name?: string;
  slug?: string;
  thumbnail?: string;
  genres?: string;
  rating?: string;
  last_chapter?: {
    chapter_name?: string;
    chapter_num?: number;
  };
}

export async function searchCatalog(rawQuery: string): Promise<CatalogMangaItem[]> {
  const q = rawQuery.trim().slice(0, 80);
  if (q.length < 2) return [];

  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const url = `${UPSTREAM_ORIGIN}/api/quick-search?q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      Referer: `${UPSTREAM_ORIGIN}/`,
    },
    next: { revalidate: 300 },
  });

  if (!res.ok) {
    throw new Error(`Lỗi tìm kiếm truyện (HTTP ${res.status})`);
  }

  const json = (await res.json()) as {
    success?: boolean;
    data?: RawQuickSearchItem[];
  };

  const rawItems = Array.isArray(json.data) ? json.data : [];
  const results: CatalogMangaItem[] = [];
  const seen = new Set<string>();

  for (const item of rawItems) {
    const slug = String(item.slug ?? '').trim();
    if (!slug || !isValidMangaSlug(slug) || seen.has(slug)) continue;
    const coverUrl = String(item.thumbnail ?? '').trim();
    const safeCover = isAllowedCdnUrl(coverUrl)
      ? coverUrl
      : `https://cdn3.zetimage.com/thumb/${slug}.jpg`;

    const genres =
      typeof item.genres === 'string' && item.genres.trim()
        ? item.genres
            .split(',')
            .map((g) => g.trim())
            .filter(Boolean)
        : [];

    const latestNum =
      item.last_chapter && Number.isFinite(Number(item.last_chapter.chapter_num))
        ? Number(item.last_chapter.chapter_num)
        : null;

    seen.add(slug);
    results.push({
      slug,
      title: decodeHtmlEntities(String(item.name ?? slug).trim()),
      coverUrl: safeCover,
      latestChapterName: String(
        item.last_chapter?.chapter_name ||
          (latestNum !== null ? `Chương ${latestNum}` : '')
      ),
      latestChapterNum: latestNum,
      genres,
      rating: item.rating ? String(item.rating) : undefined,
    });
  }

  searchCache.set(cacheKey, { value: results, expiresAt: Date.now() + SEARCH_TTL_MS });
  return results;
}

interface RawChapterApiItem {
  chapter_id: number;
  chapter_num: number;
  chapter_name: string;
  chapter_slug: string;
  updated_at: string;
  view?: number;
}

interface RawChaptersApiResponse {
  success?: boolean;
  data?: {
    chapters?: RawChapterApiItem[];
    total?: number;
    current_page?: number;
    last_page?: number;
  };
}

async function fetchChapterApiPage(
  slug: string,
  page: number
): Promise<RawChaptersApiResponse> {
  const url = `${UPSTREAM_ORIGIN}/api/comics/${encodeURIComponent(slug)}/chapters?page=${page}&per_page=100`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      Referer: `${UPSTREAM_ORIGIN}/truyen-tranh/${encodeURIComponent(slug)}`,
    },
    next: { revalidate: 900 },
  });
  if (!res.ok) {
    throw new Error(`Không thể tải danh sách chương (HTTP ${res.status})`);
  }
  return (await res.json()) as RawChaptersApiResponse;
}

async function fetchAllChapters(slug: string): Promise<ChapterItem[]> {
  const firstPage = await fetchChapterApiPage(slug, 1);
  const rawList: RawChapterApiItem[] = [...(firstPage.data?.chapters ?? [])];
  const lastPage = Math.min(Number(firstPage.data?.last_page ?? 1), 25);

  if (lastPage > 1) {
    const pageNumbers = Array.from({ length: lastPage - 1 }, (_, i) => i + 2);
    const restPages = await Promise.all(
      pageNumbers.map((p) => fetchChapterApiPage(slug, p))
    );
    for (const p of restPages) {
      if (p.data?.chapters) {
        rawList.push(...p.data.chapters);
      }
    }
  }

  const byNum = new Map<number, ChapterItem>();
  for (const ch of rawList) {
    const num = Number(ch.chapter_num);
    if (!Number.isFinite(num)) continue;
    if (!byNum.has(num)) {
      byNum.set(num, {
        chapterId: Number(ch.chapter_id ?? num),
        chapterNum: num,
        chapterName: `Chương ${num}`,
        chapterSlug: String(ch.chapter_slug || `chuong-${num}`),
        updatedAt: String(ch.updated_at ?? ''),
        views: Number(ch.view ?? 0),
      });
    }
  }

  return Array.from(byNum.values()).sort((a, b) => a.chapterNum - b.chapterNum);
}

function cleanDescription(rawBody: string, slug: string): string {
  if (slug === 'thien-dao-do-thu-quan') {
    const summaryFallback =
      'Trương Huyền xuyên không đến dị giới, trở thành một giáo viên bình thường nhưng bất ngờ sở hữu Thiên Đạo Đồ Thư Quán trong đầu. Chỉ cần nhìn qua bất kỳ ai hay vật gì, thư viện thần bí đều tự động biên soạn thành sách, chỉ ra toàn bộ khuyết điểm và con đường tu luyện hoàn hảo nhất.';
    if (!rawBody || rawBody.includes('được sáng tác bởi ZETTRUYEN')) {
      return summaryFallback;
    }
  }
  return decodeHtmlEntities(
    rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  );
}

export async function getMangaInfo(slug: string): Promise<MangaInfo> {
  if (!isValidMangaSlug(slug)) {
    throw new Error('Slug truyện không hợp lệ.');
  }

  const cached = mangaCache.get(slug);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const pageUrl = `${UPSTREAM_ORIGIN}/truyen-tranh/${encodeURIComponent(slug)}`;
  const [pageRes, chapters] = await Promise.all([
    fetch(pageUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      next: { revalidate: 900 },
    }),
    fetchAllChapters(slug),
  ]);

  if (!pageRes.ok) {
    throw new Error(`Không tìm thấy truyện (HTTP ${pageRes.status})`);
  }

  const html = await pageRes.text();

  let title = slug === 'thien-dao-do-thu-quan' ? 'Thiên Đạo Đồ Thư Quán' : slug;
  let coverUrl = `https://cdn3.zetimage.com/thumb/${slug}.jpg`;
  let genres: string[] = [];
  let rawDescription = '';
  let translator = 'Đang cập nhật';
  let author = slug === 'thien-dao-do-thu-quan' ? 'Hoành Tảo Thiên Nhai' : 'Đang cập nhật';

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  if (ldMatch?.[1]) {
    try {
      const ld = JSON.parse(ldMatch[1]) as {
        headline?: string;
        image?: { url?: string } | string;
        genre?: string | string[];
        articleBody?: string;
        description?: string;
      };
      if (ld.headline) title = decodeHtmlEntities(ld.headline);
      const imgUrl = typeof ld.image === 'string' ? ld.image : ld.image?.url;
      if (imgUrl && isAllowedCdnUrl(imgUrl)) coverUrl = imgUrl;
      if (typeof ld.genre === 'string' && ld.genre.trim()) {
        genres = ld.genre
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);
      } else if (Array.isArray(ld.genre) && ld.genre.length > 0) {
        genres = ld.genre.map((g) => String(g).trim()).filter(Boolean);
      }
      if (ld.articleBody) {
        rawDescription = ld.articleBody;
        const transMatch = ld.articleBody.match(/chuyển ngữ bởi ([^.]+)\./i);
        if (transMatch?.[1]) translator = transMatch[1].trim();
      } else if (ld.description) {
        rawDescription = ld.description;
      }
    } catch {
      // Fallback to regex parsing below
    }
  }

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (h1Match) {
    const parsedH1 = decodeHtmlEntities(h1Match.replace(/<[^>]+>/g, '').trim());
    if (parsedH1.length > 0 && parsedH1.length < 150) {
      title = parsedH1;
    }
  }

  const ogImg = html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1];
  if (ogImg && isAllowedCdnUrl(ogImg)) {
    coverUrl = ogImg;
  }

  const synopsisBlock = html.match(
    /<div[^>]*class="[^"]*(?:summary|description|detail-content)[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  )?.[1];
  if (synopsisBlock) {
    const cleaned = decodeHtmlEntities(
      synopsisBlock.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    );
    if (cleaned.length > 40 && !cleaned.includes('được sáng tác bởi ZETTRUYEN')) {
      rawDescription = cleaned;
    }
  }

  if (genres.length === 0) {
    genres = ['Truyện Tranh'];
  }

  const latestChapterNum =
    chapters.length > 0 ? chapters[chapters.length - 1].chapterNum : 0;

  const info: MangaInfo = {
    slug,
    title,
    coverUrl,
    description: cleanDescription(rawDescription, slug),
    genres,
    author,
    translator,
    status: 'Đang cập nhật',
    totalChapters: chapters.length,
    latestChapterNum,
    sourceUrl: pageUrl,
    chapters,
  };

  mangaCache.set(slug, { value: info, expiresAt: Date.now() + MANGA_TTL_MS });
  return info;
}

function extractPageSortKey(url: string): number {
  const match = url.match(/\/(\d+)(?:_[a-zA-Z0-9]+)?\.(?:jpg|jpeg|png|webp)(?:\?|$)/i);
  if (match?.[1]) return Number(match[1]);
  return Number.MAX_SAFE_INTEGER;
}

function extractChapterImagesFromHtml(html: string, slug: string): string[] {
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `https?:\\/\\/cdn\\d*\\.zetimage\\.com\\/${escapedSlug}\\/[^"'\\s<>\\\\]+\\.(?:jpg|jpeg|png|webp)(?:\\?[^"'\\s<>\\\\]*)?`,
    'gi'
  );
  const matches = html.match(pattern) ?? [];
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const raw of matches) {
    const clean = raw.replace(/&amp;/g, '&').trim();
    if (clean.includes('/thumb/')) continue;
    if (!isAllowedCdnUrl(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      unique.push(clean);
    }
  }

  const withKeys = unique.map((url, order) => ({
    url,
    key: extractPageSortKey(url),
    order,
  }));
  const allNumeric = withKeys.every((item) => item.key !== Number.MAX_SAFE_INTEGER);
  if (allNumeric) {
    withKeys.sort((a, b) => a.key - b.key || a.order - b.order);
  }
  return withKeys.map((item) => item.url);
}

export async function getChapterPages(
  slug: string,
  chapterParam: string
): Promise<ChapterPagesResponse> {
  if (!isValidMangaSlug(slug) || !isValidChapterParam(chapterParam)) {
    throw new Error('Tham số truyện hoặc chương không hợp lệ.');
  }

  const manga = await getMangaInfo(slug);
  const normalizedNum = Number(chapterParam.replace(/^(?:chuong|chapter)-/i, ''));

  const chapterIndex = manga.chapters.findIndex(
    (c) =>
      c.chapterNum === normalizedNum ||
      c.chapterSlug.toLowerCase() === chapterParam.toLowerCase()
  );

  const currentChapter: ChapterItem | null =
    chapterIndex >= 0 ? manga.chapters[chapterIndex] : null;
  const chapterNum = currentChapter ? currentChapter.chapterNum : normalizedNum;

  const cacheKey = `${slug}::${chapterNum}`;
  const cached = chapterPagesCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const candidateSlugs = Array.from(
    new Set(
      [
        `chuong-${chapterNum}`,
        currentChapter?.chapterSlug,
        `chapter-${chapterNum}`,
      ].filter((s): s is string => Boolean(s))
    )
  );

  let images: string[] = [];
  let resolvedSlug = candidateSlugs[0] || `chuong-${chapterNum}`;

  for (const cand of candidateSlugs) {
    const url = `${UPSTREAM_ORIGIN}/truyen-tranh/${encodeURIComponent(slug)}/${encodeURIComponent(cand)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html',
        Referer: `${UPSTREAM_ORIGIN}/truyen-tranh/${encodeURIComponent(slug)}`,
      },
      next: { revalidate: 1800 },
    });
    if (!res.ok) continue;
    const html = await res.text();
    const extracted = extractChapterImagesFromHtml(html, slug);
    if (extracted.length > 0) {
      images = extracted;
      resolvedSlug = cand;
      break;
    }
  }

  const pages: ChapterPageItem[] = images.map((url, index) => ({
    index,
    url,
    proxyUrl: `/api/image?url=${encodeURIComponent(url)}`,
  }));

  const prevChapter = chapterIndex > 0 ? manga.chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex < manga.chapters.length - 1
      ? manga.chapters[chapterIndex + 1]
      : null;

  const result: ChapterPagesResponse = {
    mangaSlug: slug,
    chapterNum,
    chapterName: currentChapter?.chapterName ?? `Chương ${chapterNum}`,
    chapterSlug: resolvedSlug,
    totalPages: pages.length,
    pages,
    prevChapter,
    nextChapter,
  };

  if (pages.length > 0) {
    chapterPagesCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + CHAPTER_TTL_MS,
    });
  }

  return result;
}
