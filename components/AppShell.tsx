'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Clock,
  Compass,
  HardDrive,
  LogOut,
  Moon,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useApp } from './AppProvider';
import type { ThemeMode } from '@/lib/types';

export type MainTab = 'explore' | 'bookmarks' | 'history' | 'storage';

interface AppShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  children: React.ReactNode;
}

const THEME_OPTIONS: { id: ThemeMode; label: string }[] = [
  { id: 'dark', label: 'Tối dịu' },
  { id: 'oled', label: 'Đen OLED' },
  { id: 'sepia', label: 'Giấy ấm' },
  { id: 'light', label: 'Sáng' },
];

export function AppShell({ activeTab, onSelectTab, children }: AppShellProps) {
  const {
    user,
    isOwner,
    preferences,
    setTheme,
    signOutOwner,
    bookmarks,
    chapterReads,
  } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const navItems: {
    id: MainTab;
    label: string;
    count?: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'explore',
      label: 'Khám phá',
      icon: <Compass className="w-5 h-5" />,
    },
    {
      id: 'bookmarks',
      label: 'Đánh dấu',
      count: bookmarks.length,
      icon: <Bookmark className="w-5 h-5" />,
    },
    {
      id: 'history',
      label: 'Lịch sử',
      count: chapterReads.length,
      icon: <Clock className="w-5 h-5" />,
    },
    ...(isOwner
      ? [
          {
            id: 'storage' as MainTab,
            label: 'Kho CDN',
            icon: <HardDrive className="w-5 h-5" />,
          },
        ]
      : []),
  ];

  const isDarkTheme = preferences.theme === 'dark' || preferences.theme === 'oled';

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/92 backdrop-blur-md">
        <div className="mx-auto max-w-6xl h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('explore')}
            className="font-editorial text-lg sm:text-xl font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer hover:text-[var(--accent)] transition-colors"
          >
            Thư Quán
          </button>

          {/* Zone 2: Clean Single-Line Nav Links (Desktop & Tablet) */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span className="ml-1.5 font-mono-num text-xs text-[var(--text-muted)]">
                      {item.count}
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 -bottom-[19px] h-[2px] bg-[var(--accent)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Account & Theme Menu Trigger */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-label="Cài đặt giao diện và tài khoản"
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs sm:text-sm font-medium text-[var(--text-primary)] flex items-center gap-2 hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDarkTheme ? (
                <Moon className="w-4 h-4 text-[var(--accent)]" />
              ) : (
                <Sun className="w-4 h-4 text-[var(--accent)]" />
              )}
              <span className="max-w-[110px] truncate">
                {user?.displayName?.split(' ')[0] || 'Tài khoản'}
              </span>
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 shadow-xl shadow-black/25 z-50">
                <div className="flex items-center gap-2.5 pb-3 mb-3 border-b border-[var(--border-hairline)]">
                  <div className="w-8 h-8 rounded-full bg-[var(--bg-surface-subtle)] flex items-center justify-center text-[var(--text-secondary)] shrink-0">
                    <UserIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {user?.displayName || (isOwner ? 'Chủ sở hữu' : 'Thành viên')}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {user?.email}
                    </p>
                  </div>
                </div>

                <div className="mb-3">
                  <p className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                    Giao diện bảo vệ mắt
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {THEME_OPTIONS.map((t) => {
                      const selected = preferences.theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void setTheme(t.id)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            selected
                              ? 'bg-[var(--accent)] text-[#111215]'
                              : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void signOutOwner();
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-red-400 hover:bg-[var(--bg-surface-subtle)] flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-24 md:pb-16">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar (4 tabs, compact 56px) */}
      <nav
        aria-label="Thanh điều hướng di động"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 backdrop-blur-md"
      >
        <div className={`grid ${isOwner ? 'grid-cols-4' : 'grid-cols-3'} h-full`}>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors cursor-pointer ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                <span className="scale-90">{item.icon}</span>
                <span className="text-[11px] font-medium leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
