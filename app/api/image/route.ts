import { NextResponse } from 'next/server';
import { isAllowedCdnUrl } from '@/lib/zettruyen';

const MAX_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawUrl = searchParams.get('url') ?? '';

    // Strict SSRF protection: HTTPS + allowlisted cdn*.zetimage.com host only
    if (!rawUrl || !isAllowedCdnUrl(rawUrl)) {
      return NextResponse.json(
        { error: 'Nguồn ảnh không được phép.' },
        { status: 400 }
      );
    }

    const upstream = await fetch(rawUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://www.zettruyen6.com/',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      redirect: 'manual',
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: 'Không thể tải ảnh từ CDN.' },
        { status: upstream.status === 404 ? 404 : 502 }
      );
    }

    const contentType = upstream.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return NextResponse.json(
        { error: 'Nội dung trả về không phải hình ảnh.' },
        { status: 415 }
      );
    }

    const contentLength = Number(upstream.headers.get('content-length') ?? 0);
    if (contentLength > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Ảnh vượt quá kích thước cho phép.' },
        { status: 413 }
      );
    }

    const bytes = await upstream.arrayBuffer();
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Ảnh vượt quá kích thước cho phép.' },
        { status: 413 }
      );
    }

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Image proxy error:', error);
    return NextResponse.json(
      { error: 'Lỗi khi tải ảnh.' },
      { status: 502 }
    );
  }
}
