'use client';

import React, { useCallback, useState } from 'react';
import { ImageOff, RotateCw } from 'lucide-react';
import { getPreloadedWinningUrl, isImagePreloaded } from '@/lib/image-preloader';

interface ResilientImageProps {
  src: string;
  fallbackSrc?: string;
  proxySrc?: string;
  alt: string;
  className?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  pageLabel?: string;
  aspectFallbackClass?: string;
}

export function ResilientImage({
  src,
  fallbackSrc,
  proxySrc,
  alt,
  className = '',
  loading = 'lazy',
  fetchPriority = 'auto',
  pageLabel,
  aspectFallbackClass = 'min-h-[320px]',
}: ResilientImageProps) {
  const candidates = [
    src,
    ...(fallbackSrc && fallbackSrc !== src ? [fallbackSrc] : []),
    ...(proxySrc ? [proxySrc] : []),
  ].filter(Boolean);

  const [candidateIdx, setCandidateIdx] = useState(() => {
    const winning = getPreloadedWinningUrl(src);
    if (winning) {
      const idx = candidates.indexOf(winning);
      if (idx >= 0) return idx;
    }
    return 0;
  });
  const [loaded, setLoaded] = useState(() => {
    const winning = getPreloadedWinningUrl(src);
    return Boolean(winning) || isImagePreloaded(candidates[0] ?? '');
  });
  const [retryCount, setRetryCount] = useState(0);

  const activeSrc = candidates[candidateIdx];
  const failed = !activeSrc;

  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, []);

  const handleError = () => {
    setLoaded(false);
    setCandidateIdx((idx) => idx + 1);
  };

  const handleRetry = () => {
    setCandidateIdx(0);
    setLoaded(false);
    setRetryCount((c) => c + 1);
  };

  if (failed) {
    return (
      <div
        className={`w-full flex flex-col items-center justify-center gap-3 px-6 py-12 bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-center ${aspectFallbackClass}`}
      >
        <ImageOff className="w-6 h-6 text-[var(--text-muted)]" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {pageLabel ? `Không thể tải ${pageLabel}` : 'Không thể tải hình ảnh'}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Nguồn ảnh tạm thời gián đoạn
          </p>
        </div>
        <button
          type="button"
          onClick={handleRetry}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5" />
          Tải lại ảnh
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-full overflow-hidden bg-[var(--bg-surface)]">
      {!loaded && (
        <div
          className={`w-full flex items-center justify-center bg-[var(--bg-surface)] ${aspectFallbackClass}`}
          aria-hidden="true"
        >
          <span className="font-mono-num text-xs text-[var(--text-muted)]">
            {pageLabel ?? 'Đang tải...'}
          </span>
        </div>
      )}
      <img
        ref={imgRef}
        key={`${activeSrc}-${retryCount}`}
        src={activeSrc}
        alt={alt}
        loading={loading}
        fetchPriority={fetchPriority}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={handleError}
        className={`${className} ${loaded ? 'opacity-100' : 'opacity-0 absolute inset-0'} transition-opacity duration-200`}
      />
    </div>
  );
}
