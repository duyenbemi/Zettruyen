import { NextResponse } from 'next/server';
import { searchCatalog } from '@/lib/zettruyen';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get('q') ?? '').trim();

    if (q.length < 2) {
      return NextResponse.json({ query: q, items: [] });
    }

    const items = await searchCatalog(q);
    return NextResponse.json(
      { query: q, items },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      }
    );
  } catch (error) {
    console.error('Search API error:', error);
    return NextResponse.json(
      { error: 'Không thể tìm kiếm truyện lúc này.' },
      { status: 502 }
    );
  }
}
