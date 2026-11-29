import { NextResponse } from 'next/server';
import {
  getChapterPages,
  isValidChapterParam,
  isValidMangaSlug,
} from '@/lib/zettruyen';

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string; chapter: string }> }
) {
  try {
    const { slug, chapter } = await context.params;
    if (!isValidMangaSlug(slug) || !isValidChapterParam(chapter)) {
      return NextResponse.json(
        { error: 'Tham số truyện hoặc chương không hợp lệ.' },
        { status: 400 }
      );
    }

    const data = await getChapterPages(slug, chapter);
    if (data.pages.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy ảnh cho chương này.' },
        { status: 404 }
      );
    }

    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600',
      },
    });
  } catch (error) {
    console.error('Error fetching chapter pages:', error);
    return NextResponse.json(
      { error: 'Không thể tải trang truyện từ nguồn CDN.' },
      { status: 502 }
    );
  }
}
