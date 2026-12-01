'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useApp } from '@/components/AppProvider';
import { LoginView } from '@/components/LoginView';
import { AppShell } from '@/components/AppShell';
import { MangaDetailView } from '@/components/MangaDetailView';
import { FEATURED_MANGA_SLUG } from '@/lib/types';

export default function MangaDetailPage() {
  const { user, authLoading } = useApp();
  const router = useRouter();
  const params = useParams<{ slug: string }>();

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

  const slug = String(params?.slug ?? FEATURED_MANGA_SLUG);

  return (
    <AppShell
      activeTab="explore"
      onSelectTab={(tab) => {
        router.push(tab === 'explore' ? '/' : `/?tab=${tab}`);
      }}
    >
      <MangaDetailView
        slug={slug}
        onBackToHome={() => router.push('/')}
        onOpenStorageTab={() => router.push('/?tab=storage')}
        onOpenChapter={(targetSlug, chapterNum, initialPage = 0) => {
          const query = initialPage > 0 ? `?page=${initialPage}` : '';
          router.push(
            `/read/${encodeURIComponent(targetSlug)}/${chapterNum}${query}`
          );
        }}
      />
    </AppShell>
  );
}
