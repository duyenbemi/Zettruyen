'use client';

import React, { Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '@/components/AppProvider';
import { LoginView } from '@/components/LoginView';
import { ChapterReader } from '@/components/ChapterReader';
import { FEATURED_MANGA_SLUG } from '@/lib/types';

function SingleSegmentReadContent() {
  const { user, authLoading } = useApp();
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();

  if (authLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="w-6 h-6 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  const rawParam = String(params?.slug ?? '1');
  const parsedChapter = Number(rawParam.replace(/^(?:chuong|chapter)-/i, ''));
  const chapterNum =
    Number.isFinite(parsedChapter) && parsedChapter >= 0 ? parsedChapter : 1;

  const rawPage = Number(searchParams.get('page') ?? 0);
  const initialPage =
    Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 0;

  return (
    <ChapterReader
      key={`${FEATURED_MANGA_SLUG}-${chapterNum}-${initialPage}`}
      mangaSlug={FEATURED_MANGA_SLUG}
      chapterNum={chapterNum}
      initialPage={initialPage}
      onNavigateChapter={(nextNum, page = 0) => {
        const query = page > 0 ? `?page=${page}` : '';
        router.push(`/read/${FEATURED_MANGA_SLUG}/${nextNum}${query}`);
      }}
      onBackToManga={() => router.push(`/truyen/${FEATURED_MANGA_SLUG}`)}
    />
  );
}

export default function SingleSegmentReadPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
          <div className="w-6 h-6 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
        </div>
      }
    >
      <SingleSegmentReadContent />
    </Suspense>
  );
}
