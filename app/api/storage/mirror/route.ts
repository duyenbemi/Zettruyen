import { NextResponse } from 'next/server';
import {
  getAppwriteConfig,
  makeDeterministicFileId,
  uploadImageFromCdnToAppwrite,
  verifyOwnerRequest,
} from '@/lib/appwrite';
import { recordManifestEntry } from '@/lib/appwrite-manifest-store';
import { getChapterPages, getMangaInfo, isValidMangaSlug } from '@/lib/zettruyen';

const CONCURRENCY = 8;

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

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function POST(request: Request) {
  try {
    // 1. Server-side Firebase Owner Verification
    const authResult = await verifyOwnerRequest(request);
    if (!authResult.ok) {
      return NextResponse.json({ error: authResult.error }, { status: 401 });
    }

    // 2. Verify Appwrite server configuration
    const cfg = getAppwriteConfig();
    if (!cfg.apiKey) {
      return NextResponse.json(
        { error: 'Thiếu biến môi trường APP_WRITE_API_KEY trên máy chủ.' },
        { status: 503 }
      );
    }
    if (!cfg.projectId) {
      return NextResponse.json(
        {
          error:
            'Thiếu APPWRITE_PROJECT_ID trong cấu hình máy chủ (.env). Vui lòng thêm APPWRITE_PROJECT_ID (và APPWRITE_ENDPOINT nếu dùng region riêng) rồi thử lại.',
        },
        { status: 400 }
      );
    }

    // 3. Validate request payload
    const body = (await request.json().catch(() => null)) as {
      slug?: string;
      type?: 'cover' | 'chapter';
      chapterNum?: number;
    } | null;

    const slug = String(body?.slug ?? '').trim();
    const type = body?.type === 'cover' ? 'cover' : 'chapter';

    if (!isValidMangaSlug(slug)) {
      return NextResponse.json({ error: 'Slug truyện không hợp lệ.' }, { status: 400 });
    }

    if (type === 'cover') {
      const manga = await getMangaInfo(slug);
      const fileId = makeDeterministicFileId(slug, -1, 0);
      const uploaded = await uploadImageFromCdnToAppwrite({
        sourceUrl: manga.coverUrl,
        fileId,
        filename: `${slug}-cover.jpg`,
        cfg,
      });

      await recordManifestEntry({
        endpoint: cfg.endpoint,
        bucketId: cfg.bucketId,
        projectId: cfg.projectId,
        slug,
        chapterNum: -1,
        fileIds: [uploaded.fileId],
      });

      return NextResponse.json({
        slug,
        chapterNum: -1,
        bucketId: cfg.bucketId,
        projectId: cfg.projectId,
        endpoint: cfg.endpoint,
        fileIds: [uploaded.fileId],
        publicUrls: [uploaded.publicUrl],
        uploadedCount: uploaded.skippedExisting ? 0 : 1,
        skippedCount: uploaded.skippedExisting ? 1 : 0,
      });
    }

    const chapterNum = Number(body?.chapterNum);
    if (!Number.isFinite(chapterNum) || chapterNum < 0 || chapterNum > 100000) {
      return NextResponse.json({ error: 'Số chương không hợp lệ.' }, { status: 400 });
    }

    const chapterData = await getChapterPages(slug, String(chapterNum));
    if (chapterData.pages.length === 0) {
      return NextResponse.json(
        { error: `Không tìm thấy ảnh cho Chương ${chapterNum}.` },
        { status: 404 }
      );
    }

    const uploadedPages = await mapWithConcurrency(
      chapterData.pages,
      CONCURRENCY,
      async (page) => {
        const fileId = makeDeterministicFileId(slug, chapterNum, page.index);
        return uploadImageFromCdnToAppwrite({
          sourceUrl: page.url,
          fileId,
          filename: `${slug}-ch${chapterNum}-p${page.index}.jpg`,
          cfg,
        });
      }
    );

    const fileIds = uploadedPages.map((p) => p.fileId).filter(Boolean);
    if (fileIds.length === 0 || fileIds.length !== chapterData.pages.length) {
      return NextResponse.json(
        {
          error: `Chỉ tải được ${fileIds.length}/${chapterData.pages.length} ảnh cho Chương ${chapterNum}. Vui lòng thử lại.`,
        },
        { status: 502 }
      );
    }

    const uploadedCount = uploadedPages.filter((p) => !p.skippedExisting).length;
    const skippedCount = uploadedPages.length - uploadedCount;

    await recordManifestEntry({
      endpoint: cfg.endpoint,
      bucketId: cfg.bucketId,
      projectId: cfg.projectId,
      slug,
      chapterNum,
      fileIds,
    });

    return NextResponse.json({
      slug,
      chapterNum,
      bucketId: cfg.bucketId,
      projectId: cfg.projectId,
      endpoint: cfg.endpoint,
      fileIds,
      publicUrls: uploadedPages.map((p) => p.publicUrl),
      uploadedCount,
      skippedCount,
    });
  } catch (error) {
    console.error('Appwrite mirror error:', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Không thể đồng bộ ảnh lên Appwrite Storage.',
      },
      { status: 502 }
    );
  }
}
