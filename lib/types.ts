export type ThemeMode = 'dark' | 'oled' | 'sepia' | 'light';
export type ReadingMode = 'vertical' | 'paged';
export type ImageWidthMode = 'compact' | 'fit' | 'wide';

export interface CatalogMangaItem {
  slug: string;
  title: string;
  coverUrl: string;
  latestChapterName: string;
  latestChapterNum: number | null;
  genres: string[];
  rating?: string;
}

export interface CatalogPageResponse {
  page: number;
  hasMore: boolean;
  items: CatalogMangaItem[];
}

export interface ChapterItem {
  chapterId: number;
  chapterNum: number;
  chapterName: string;
  chapterSlug: string;
  updatedAt: string;
  views: number;
}

export interface MangaInfo {
  slug: string;
  title: string;
  coverUrl: string;
  description: string;
  genres: string[];
  author: string;
  translator: string;
  status: string;
  totalChapters: number;
  latestChapterNum: number;
  sourceUrl: string;
  chapters: ChapterItem[];
}

export interface ChapterPageItem {
  index: number;
  url: string;
  proxyUrl: string;
}

export interface ChapterPagesResponse {
  mangaSlug: string;
  chapterNum: number;
  chapterName: string;
  chapterSlug: string;
  totalPages: number;
  pages: ChapterPageItem[];
  prevChapter: ChapterItem | null;
  nextChapter: ChapterItem | null;
}

export interface BookmarkRecord {
  id: string;
  userId: string;
  mangaSlug: string;
  mangaTitle: string;
  coverUrl: string;
  chapterNum: number;
  chapterName: string;
  chapterSlug: string;
  pageIndex: number;
  totalPages: number;
  note: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ReadingHistoryRecord {
  id: string;
  userId: string;
  mangaSlug: string;
  mangaTitle: string;
  coverUrl: string;
  lastChapterNum: number;
  lastChapterName: string;
  lastChapterSlug: string;
  lastPageIndex: number;
  totalPages: number;
  progressPercent: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChapterReadRecord {
  id: string;
  userId: string;
  mangaSlug: string;
  mangaTitle: string;
  chapterNum: number;
  chapterName: string;
  chapterSlug: string;
  lastPageIndex: number;
  totalPages: number;
  progressPercent: number;
  completed: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MirroredChapterRecord {
  id: string;
  userId: string;
  mangaSlug: string;
  chapterNum: number; // -1 for cover, >= 0 for chapter
  bucketId: string;
  projectId: string;
  endpoint: string;
  fileIds: string[];
  pageCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AppwriteStatusResponse {
  configured: boolean;
  hasApiKey: boolean;
  hasProjectId: boolean;
  projectId: string;
  bucketId: string;
  bucketName: string;
  endpoint: string;
  missingFields: string[];
}

export interface AllowedUserRecord {
  id: string; // normalized lowercase email
  email: string;
  role: 'reader';
  note: string;
  addedByUid: string;
  addedByEmail: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type BackgroundSyncJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface BackgroundSyncLogItem {
  id: string;
  label: string;
  status: 'ok' | 'error';
  detail: string;
  timestamp: string;
}

export interface BackgroundSyncJob {
  id: string;
  slug: string;
  mangaTitle: string;
  status: BackgroundSyncJobStatus;
  fromChapter: number | null;
  toChapter: number | null;
  skipMirrored: boolean;
  includeCover: boolean;
  totalTargets: number;
  completedTargets: number;
  failedTargets: number;
  skippedTargets: number;
  currentLabel: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
  logs: BackgroundSyncLogItem[];
}

export interface AppwriteManifestSnapshot {
  endpoint: string;
  bucketId: string;
  projectId: string;
  updatedAt: string;
  mangas: Record<
    string,
    {
      coverFileId?: string;
      chapters: Record<string, string[]>;
    }
  >;
}

export interface ReaderPreferences {
  theme: ThemeMode;
  readingMode: ReadingMode;
  imageWidth: ImageWidthMode;
  brightness: number;
  autoHideBars: boolean;
}

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  theme: 'dark',
  readingMode: 'vertical',
  imageWidth: 'fit',
  brightness: 100,
  autoHideBars: true,
};

export const FEATURED_MANGA_SLUG = 'thien-dao-do-thu-quan';

export function buildAppwritePublicUrl(
  endpoint: string,
  bucketId: string,
  fileId: string,
  projectId: string
): string {
  const cleanEndpoint = endpoint.replace(/\/+$/, '');
  return `${cleanEndpoint}/storage/buckets/${encodeURIComponent(bucketId)}/files/${encodeURIComponent(fileId)}/view?project=${encodeURIComponent(projectId)}`;
}

export function getMangaHref(slug: string): string {
  return `/truyen/${encodeURIComponent(slug)}`;
}

export function getChapterHref(
  slug: string,
  chapterNum: number,
  initialPage = 0
): string {
  const query = initialPage > 0 ? `?page=${initialPage}` : '';
  return `/read/${encodeURIComponent(slug)}/${chapterNum}${query}`;
}
