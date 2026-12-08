import React, { useState } from 'react';
import { Mountain } from 'lucide-react';
import { isValidImageSrc } from '../lib/utils';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  fallbackSubtitle,
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || !isValidImageSrc(src) || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0B4F6C] via-[#135D76] to-[#146C43] text-white p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Mountain className="w-8 h-8 opacity-85 mb-2" />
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
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
}
