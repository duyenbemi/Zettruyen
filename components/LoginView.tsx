'use client';

import React, { useState } from 'react';
import { BookOpen, Check, Copy, ExternalLink, Lock, LogIn } from 'lucide-react';
import { useApp } from './AppProvider';

export function LoginView() {
  const { signInOwner, signInOwnerRedirect, signingIn, authError, authErrorDetail } =
    useApp();
  const [copied, setCopied] = useState(false);

  const handleCopyDomain = async (domain: string) => {
    try {
      await navigator.clipboard.writeText(domain);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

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
          Đăng nhập bằng tài khoản Google được cấp phép để đọc truyện với giao diện tối bảo vệ mắt,
          lưu vị trí trang và đồng bộ đánh dấu giữa điện thoại, máy tính bảng và laptop.
        </p>

        {authError && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3.5 text-sm text-red-300 leading-relaxed space-y-3"
          >
            <p>{authError}</p>

            {authErrorDetail?.unauthorizedDomain && (
              <div className="space-y-2.5 pt-2 border-t border-red-500/20 text-xs">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-3 py-2">
                  <code className="font-mono-num text-[var(--text-primary)] truncate">
                    {authErrorDetail.unauthorizedDomain}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyDomain(authErrorDetail.unauthorizedDomain!)
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[var(--text-primary)] shrink-0 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Đã chép</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Chép domain</span>
                      </>
                    )}
                  </button>
                </div>

                {authErrorDetail.consoleUrl && (
                  <a
                    href={authErrorDetail.consoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[var(--accent)] hover:underline font-medium"
                  >
                    <span>Mở Firebase Console → Authentication → Authorized domains</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                )}
              </div>
            )}

            {authErrorDetail?.canTryRedirect && (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInOwnerRedirect()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer disabled:opacity-50"
              >
                <span>Thử đăng nhập bằng chuyển hướng trang</span>
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => void signInOwner()}
          disabled={signingIn}
          className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[var(--accent)] text-[#111215] font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          <span>{signingIn ? 'Đang xác thực...' : 'Đăng nhập bằng Google'}</span>
        </button>

        <div className="mt-6 pt-6 border-t border-[var(--border-hairline)] flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Quyền truy cập riêng tư · Dành cho chủ sở hữu và tài khoản được cấp phép</span>
        </div>
      </div>
    </main>
  );
}
