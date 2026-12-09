import React, { useState } from 'react';
import { Mountain } from 'lucide-react';
import { isValidImageSrc } from '../lib/utils';

/**
 * Transparently upgrades legacy local .jpg asset paths (e.g. stored in older Firestore documents)
 * to their 91%-smaller .webp equivalents without breaking external URLs or Data URLs.
 */
export function resolveOptimizedAssetSrc(src?: string): string {
  if (!src) return '';
  if (src.startsWith('/src/assets/images/') && src.endsWith('.jpg')) {
    return `${src.slice(0, -4)}.webp`;
  }
  return src;
}

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
  priority?: boolean;
  width?: number;
  height?: number;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  fallbackSubtitle,
  priority = false,
  width,
  height,
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveOptimizedAssetSrc(src);

  if (!resolvedSrc || !isValidImageSrc(resolvedSrc) || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0B2545] via-[#134074] to-[#071B33] text-white p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Mountain className="w-8 h-8 text-[#F5B700] opacity-85 mb-2" />
        <span className="font-display text-base font-medium tracking-tight">
          {fallbackTitle || alt}
        </span>
        {fallbackSubtitle && (
          <span className="text-xs text-white/75 mt-1">{fallbackSubtitle}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      width={width}
      height={height}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      fetchPriority={priority ? 'high' : 'low'}
    />
  );
}
