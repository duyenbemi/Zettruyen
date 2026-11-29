'use client';

import React, { useState } from 'react';
import { Bookmark, BookOpen, Check, Pencil, Trash2, X } from 'lucide-react';
import { useApp } from './AppProvider';

interface BookmarksViewProps {
  onOpenChapter: (slug: string, chapterNum: number, initialPage?: number) => void;
}

function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function BookmarksView({ onOpenChapter }: BookmarksViewProps) {
  const { bookmarks, saveBookmark, deleteBookmark } = useApp();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [saving, setSaving] = useState(false);

  const startEdit = (id: string, currentNote: string) => {
    setEditingId(id);
    setDraftNote(currentNote);
  };

  const commitEdit = async (b: (typeof bookmarks)[number]) => {
    setSaving(true);
    try {
      await saveBookmark({
        mangaSlug: b.mangaSlug,
        mangaTitle: b.mangaTitle,
        coverUrl: b.coverUrl,
        chapterNum: b.chapterNum,
        chapterName: b.chapterName,
        chapterSlug: b.chapterSlug,
        pageIndex: b.pageIndex,
        totalPages: b.totalPages,
        note: draftNote.trim(),
      });
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight">
            Trang đã đánh dấu
          </h1>
          <span className="font-mono-num text-sm text-[var(--text-muted)]">
            {bookmarks.length} mục
          </span>
        </div>
        <p className="text-xs sm:text-sm text-[var(--text-muted)]">
          Lưu chính xác chương và trang cho từng bộ truyện để mở lại nhanh chóng
        </p>
      </div>

      {bookmarks.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-16 px-6 text-center max-w-xl mx-auto">
          <Bookmark className="w-7 h-7 text-[var(--text-muted)] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
            Chưa có đánh dấu nào
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Trong lúc đọc truyện, nhấn biểu tượng đánh dấu trên thanh công cụ (hoặc phím B)
            để lưu lại đúng trang đang xem kèm ghi chú riêng.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {bookmarks.map((b) => {
            const isEditing = editingId === b.id;
            return (
              <div
                key={b.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--bg-surface-subtle)]/40 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenChapter(b.mangaSlug, b.chapterNum, b.pageIndex)
                      }
                      className="text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors text-left cursor-pointer"
                    >
                      {b.chapterName}
                    </button>
                    <span aria-hidden="true" className="text-[var(--text-muted)]">
                      ·
                    </span>
                    <span className="font-mono-num text-xs sm:text-sm text-[var(--accent)]">
                      Trang {b.pageIndex + 1}
                      {b.totalPages > 0 ? `/${b.totalPages}` : ''}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-muted)]">
                    <span>{b.mangaTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      Lưu lúc {formatDateTime(b.updatedAtMs)}
                    </span>
                  </div>

                  {isEditing ? (
                    <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-lg">
                      <input
                        type="text"
                        maxLength={300}
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        placeholder="Thêm ghi chú ngắn..."
                        className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void commitEdit(b)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[#111215] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Lưu
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    b.note && (
                      <p className="text-sm text-[var(--text-secondary)] pt-1 leading-relaxed">
                        “{b.note}”
                      </p>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChapter(b.mangaSlug, b.chapterNum, b.pageIndex)
                    }
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent)] text-[#111215] text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    Mở trang
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(b.id, b.note)}
                    aria-label="Sửa ghi chú đánh dấu"
                    className="min-h-[42px] min-w-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteBookmark(b.id)}
                    aria-label="Xóa đánh dấu"
                    className="min-h-[42px] min-w-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-red-400 hover:border-red-400/50 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
