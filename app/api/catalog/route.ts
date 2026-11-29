import { NextResponse } from 'next/server';
import { getCatalogPage } from '@/lib/zettruyen';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawPage = Number(searchParams.get('page') ?? '1');
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const data = await getCatalogPage(page);
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200',
      },
    });
  } catch (error) {
    console.error('Catalog crawl error:', error);
    return NextResponse.json(
      { error: 'Không thể tải danh sách truyện từ nguồn.' },
      { status: 502 }
    );
  }
}
