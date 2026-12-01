'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '@/components/AppProvider';
import { LoginView } from '@/components/LoginView';
import { AppShell, type MainTab } from '@/components/AppShell';
import { HomeCatalogView } from '@/components/HomeCatalogView';
import { BookmarksView } from '@/components/BookmarksView';
import { HistoryView } from '@/components/HistoryView';
import { StorageSyncView } from '@/components/StorageSyncView';

const VALID_TABS: MainTab[] = ['explore', 'bookmarks', 'history', 'storage'];

function HomeContent() {
  const { user, isOwner, authLoading } = useApp();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramTab = searchParams.get('tab') as MainTab | null;
  const initialTab: MainTab =
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'explore';

  const [activeTab, setActiveTab] = useState<MainTab>(initialTab);
  const effectiveTab: MainTab =
    activeTab === 'storage' && !isOwner ? 'explore' : activeTab;

  if (authLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-6 h-6 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
          <span className="text-xs text-[var(--text-muted)]">Đang khởi tạo...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  const handleOpenManga = (slug: string) => {
    router.push(`/truyen/${encodeURIComponent(slug)}`);
  };

  const handleOpenChapter = (
    slug: string,
    chapterNum: number,
    initialPage = 0
  ) => {
    const query = initialPage > 0 ? `?page=${initialPage}` : '';
    router.push(`/read/${encodeURIComponent(slug)}/${chapterNum}${query}`);
  };

  return (
    <AppShell activeTab={effectiveTab} onSelectTab={setActiveTab}>
      {effectiveTab === 'explore' && (
        <HomeCatalogView
          onOpenManga={handleOpenManga}
          onOpenChapter={handleOpenChapter}
          onOpenStorageTab={() => setActiveTab('storage')}
        />
      )}
      {effectiveTab === 'bookmarks' && (
        <BookmarksView onOpenChapter={handleOpenChapter} />
      )}
      {effectiveTab === 'history' && (
        <HistoryView onOpenChapter={handleOpenChapter} />
      )}
      {effectiveTab === 'storage' && isOwner && <StorageSyncView />}
    </AppShell>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
          <div className="w-6 h-6 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
