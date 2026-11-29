'use client';

import React from 'react';
import { BookOpen, Clock, Trash2 } from 'lucide-react';
import { useApp } from './AppProvider';

interface HistoryViewProps {
  onOpenChapter: (slug: string, chapterNum: number, initialPage?: number) => void;
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return new Date(ms).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function HistoryView({ onOpenChapter }: HistoryViewProps) {
  const { history, chapterReads, deleteHistoryEntry } = useApp();
  const latest = history[0] ?? null;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight">
            Lịch sử đọc
          </h1>
          <span className="font-mono-num text-sm text-[var(--text-muted)]">
            {chapterReads.length} chương
          </span>
        </div>
        <p className="text-xs sm:text-sm text-[var(--text-muted)]">
          Tự động đồng bộ vị trí đọc giữa mọi thiết bị của bạn
        </p>
      </div>

      {/* Latest Resume Checkpoint Banner */}
      {latest && (
        <section className="rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-surface)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-medium text-[var(--accent)]">
              Đọc gần nhất · {formatRelativeTime(latest.updatedAtMs)}
            </p>
            <h2 className="font-editorial text-xl font-semibold text-[var(--text-primary)] truncate">
              {latest.mangaTitle} — {latest.lastChapterName}
            </h2>
            <p className="font-mono-num text-xs sm:text-sm text-[var(--text-secondary)]">
              Trang {latest.lastPageIndex + 1}
              {latest.totalPages > 0 ? ` / ${latest.totalPages}` : ''} ·{' '}
              {latest.progressPercent}% chương
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenChapter(
                latest.mangaSlug,
                latest.lastChapterNum,
                latest.lastPageIndex
              )
            }
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[#111215] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            Đọc tiếp ngay
          </button>
        </section>
      )}

      {chapterReads.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-16 px-6 text-center max-w-xl mx-auto">
          <Clock className="w-7 h-7 text-[var(--text-muted)] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
            Chưa có lịch sử đọc
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Khi bạn mở bất kỳ chương truyện nào, tiến độ từng trang sẽ tự động được
            lưu tại đây để tiếp tục đọc bất cứ lúc nào.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {chapterReads.map((item) => (
            <div
              key={item.id}
              className="p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-[var(--bg-surface-subtle)]/40 transition-colors"
            >
              <button
                type="button"
                onClick={() =>
                  onOpenChapter(
                    item.mangaSlug,
                    item.chapterNum,
                    item.completed ? 0 : item.lastPageIndex
                  )
                }
                className="min-w-0 flex-1 text-left space-y-2 cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span className="text-sm sm:text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors">
                    {item.chapterName}
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">
                    ·
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {item.mangaTitle}
                  </span>
                </div>

                <div className="flex items-center gap-3 max-w-sm">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                      style={{
                        width: `${Math.min(100, Math.max(4, item.progressPercent))}%`,
                      }}
                    />
                  </div>
                  <span className="font-mono-num text-xs text-[var(--text-secondary)] whitespace-nowrap">
                    {item.completed
                      ? 'Đã đọc xong'
                      : `Trang ${item.lastPageIndex + 1}/${item.totalPages}`}
                  </span>
                </div>

                <p className="font-mono-num text-xs text-[var(--text-muted)]">
                  {formatRelativeTime(item.updatedAtMs)}
                </p>
              </button>

              <button
                type="button"
                onClick={() => void deleteHistoryEntry(item.id)}
                aria-label={`Xóa lịch sử ${item.chapterName}`}
                className="min-h-[42px] min-w-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-red-400 hover:border-red-400/50 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
