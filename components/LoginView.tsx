'use client';

import React from 'react';
import { BookOpen, Lock, LogIn } from 'lucide-react';
import { useApp } from './AppProvider';

export function LoginView() {
  const { signInOwner, signingIn, authError } = useApp();

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-5 py-12 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 sm:p-10">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center text-[var(--accent)]">
            <BookOpen className="w-5 h-5" />
          </div>
          <span className="font-editorial text-xl font-semibold tracking-tight">
            Thư Quán
          </span>
        </div>

        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-balance mb-3">
          Không gian đọc truyện cá nhân
        </h1>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-8">
          Đăng nhập bằng tài khoản chủ sở hữu để đọc truyện với giao diện tối bảo vệ mắt,
          lưu vị trí trang và đồng bộ đánh dấu giữa điện thoại, máy tính bảng và laptop.
        </p>

        {authError && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400 leading-relaxed"
          >
            {authError}
          </div>
        )}

        <button
          type="button"
          onClick={signInOwner}
          disabled={signingIn}
          className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[var(--accent)] text-[#111215] font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          <span>{signingIn ? 'Đang xác thực...' : 'Đăng nhập bằng Google'}</span>
        </button>

        <div className="mt-6 pt-6 border-t border-[var(--border-hairline)] flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Quyền truy cập riêng tư · Chỉ chủ sở hữu được phép đăng nhập</span>
        </div>
      </div>
    </main>
  );
}
