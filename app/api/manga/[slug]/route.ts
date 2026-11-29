import { NextResponse } from 'next/server';
import { getMangaInfo, isValidMangaSlug } from '@/lib/zettruyen';

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    if (!isValidMangaSlug(slug)) {
      return NextResponse.json(
        { error: 'Mã truyện không hợp lệ.' },
        { status: 400 }
      );
    }

    const manga = await getMangaInfo(slug);
    return NextResponse.json(manga, {
      headers: {
        'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
      },
    });
  } catch (error) {
    console.error('Error fetching manga info:', error);
    return NextResponse.json(
      { error: 'Không thể tải thông tin truyện từ nguồn.' },
      { status: 502 }
    );
  }
}
