import { NextResponse } from 'next/server';
import { getAppwriteConfig, verifyOwnerRequest } from '@/lib/appwrite';
import {
  cancelBackgroundSyncJob,
  enqueueBackgroundSyncJob,
  listBackgroundJobs,
} from '@/lib/background-sync';
import { isValidMangaSlug } from '@/lib/zettruyen';

const VALID_JOB_ID_REGEX = /^job_[0-9]+_[a-f0-9]+$/;

export async function GET(request: Request) {
  const authResult = await verifyOwnerRequest(request);
  if (!authResult.ok) {
    return NextResponse.json({ error: authResult.error }, { status: 401 });
  }

  const data = await listBackgroundJobs();
  return NextResponse.json(data, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: Request) {
  const authResult = await verifyOwnerRequest(request);
  if (!authResult.ok) {
    return NextResponse.json({ error: authResult.error }, { status: 401 });
  }

  const cfg = getAppwriteConfig();
  if (!cfg.apiKey) {
    return NextResponse.json(
      { error: 'Thiếu biến môi trường APP_WRITE_API_KEY trên máy chủ.' },
      { status: 503 }
    );
  }
  if (!cfg.projectId) {
    return NextResponse.json(
      { error: 'Thiếu APPWRITE_PROJECT_ID trong cấu hình máy chủ.' },
      { status: 400 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    slug?: string;
    mangaTitle?: string;
    fromChapter?: number | null;
    toChapter?: number | null;
    skipMirrored?: boolean;
    includeCover?: boolean;
    skipChapters?: number[];
  } | null;

  const slug = String(body?.slug ?? '').trim();
  if (!isValidMangaSlug(slug)) {
    return NextResponse.json({ error: 'Slug truyện không hợp lệ.' }, { status: 400 });
  }

  const fromChapter =
    body?.fromChapter === null || body?.fromChapter === undefined
      ? null
      : Number(body.fromChapter);
  const toChapter =
    body?.toChapter === null || body?.toChapter === undefined
      ? null
      : Number(body.toChapter);

  if (
    (fromChapter !== null && (!Number.isFinite(fromChapter) || fromChapter < 0 || fromChapter > 100000)) ||
    (toChapter !== null && (!Number.isFinite(toChapter) || toChapter < 0 || toChapter > 100000))
  ) {
    return NextResponse.json(
      { error: 'Khoảng chương cần đồng bộ không hợp lệ.' },
      { status: 400 }
    );
  }

  try {
    const result = await enqueueBackgroundSyncJob({
      slug,
      mangaTitle: typeof body?.mangaTitle === 'string' ? body.mangaTitle : slug,
      fromChapter,
      toChapter,
      skipMirrored: body?.skipMirrored !== false,
      includeCover: body?.includeCover !== false,
      skipChapters: Array.isArray(body?.skipChapters) ? body.skipChapters : undefined,
    });

    return NextResponse.json(result, {
      status: result.alreadyActive ? 200 : 202,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Không thể tạo tác vụ đồng bộ ngầm.',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const authResult = await verifyOwnerRequest(request);
  if (!authResult.ok) {
    return NextResponse.json({ error: authResult.error }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = (searchParams.get('id') ?? '').trim();
  if (!VALID_JOB_ID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Mã tác vụ không hợp lệ.' }, { status: 400 });
  }

  const result = await cancelBackgroundSyncJob(id);
  if (!result.ok) {
    return NextResponse.json({ error: 'Không tìm thấy tác vụ.' }, { status: 404 });
  }

  return NextResponse.json(result, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
