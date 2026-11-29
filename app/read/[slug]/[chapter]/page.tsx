'use client';

import React, { Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '@/components/AppProvider';
import { LoginView } from '@/components/LoginView';
import { ChapterReader } from '@/components/ChapterReader';
import { FEATURED_MANGA_SLUG } from '@/lib/types';

function MultiMangaReaderContent() {
  const { user, authLoading } = useApp();
  const router = useRouter();
  const params = useParams<{ slug: string; chapter: string }>();
  const searchParams = useSearchParams();

  if (authLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-6 h-6 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
          <span className="text-xs text-[var(--text-muted)]">Đang mở chương...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  const mangaSlug = String(params?.slug ?? FEATURED_MANGA_SLUG);
  const rawChapter = String(params?.chapter ?? '1');
  const parsedChapter = Number(rawChapter.replace(/^(?:chuong|chapter)-/i, ''));
  const chapterNum =
    Number.isFinite(parsedChapter) && parsedChapter >= 0 ? parsedChapter : 1;

  const rawPage = Number(searchParams.get('page') ?? 0);
  const initialPage =
    Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 0;

  return (
    <ChapterReader
      key={`${mangaSlug}-${chapterNum}-${initialPage}`}
      mangaSlug={mangaSlug}
      chapterNum={chapterNum}
      initialPage={initialPage}
      onNavigateChapter={(nextNum, page = 0) => {
        const query = page > 0 ? `?page=${page}` : '';
        router.push(`/read/${encodeURIComponent(mangaSlug)}/${nextNum}${query}`);
      }}
      onBackToManga={() => router.push(`/truyen/${encodeURIComponent(mangaSlug)}`)}
    />
  );
}

export default function ReadSlugChapterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
          <div className="w-6 h-6 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
        </div>
      }
    >
      <MultiMangaReaderContent />
    </Suspense>
  );
}
