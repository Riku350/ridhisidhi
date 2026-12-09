import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Film,
  MessageCircle,
  Pause,
  Play,
} from 'lucide-react';
import type { HeroBanner, HeroVideo, ServiceItem, WebsiteSettings } from '../types/models';
import { buildWhatsAppLink } from '../lib/utils';
import { resolveOptimizedAssetSrc } from './SafeImage';

interface HeroBannerShowcaseProps {
  banners: HeroBanner[];
  heroVideos?: HeroVideo[];
  settings: WebsiteSettings;
  services: ServiceItem[];
  onExploreActivities: () => void;
  onQuickBook: () => void;
  onNavigateDestination: (destination: string) => void;
}

export const HeroBannerShowcase: React.FC<HeroBannerShowcaseProps> = ({
  banners,
  heroVideos = [],
  settings,
  services,
  onExploreActivities,
  onQuickBook,
  onNavigateDestination,
}) => {
  const [failedVideoIds, setFailedVideoIds] = useState<Record<string, boolean>>({});
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : true
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false
      : false
  );

  // Mobile disables background video by default for instant speed; desktop video is optional (user can toggle on/off).
  const [videoEnabledByUser, setVideoEnabledByUser] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqMobile = window.matchMedia('(max-width: 767px)');
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setIsMobile(mqMobile.matches);
      setPrefersReducedMotion(mqMotion.matches);
    };
    sync();
    mqMobile.addEventListener('change', sync);
    mqMotion.addEventListener('change', sync);
    return () => {
      mqMobile.removeEventListener('change', sync);
      mqMotion.removeEventListener('change', sync);
    };
  }, []);

  const activeVideos = useMemo(() => {
    return [...heroVideos]
      .filter((v) => v.active && Boolean(v.videoUrl) && !failedVideoIds[v.id])
      .sort((a, b) => {
        if (a.isHomepagePrimary && !b.isHomepagePrimary) return -1;
        if (!a.isHomepagePrimary && b.isHomepagePrimary) return 1;
        return (a.displayOrder ?? 99) - (b.displayOrder ?? 99);
      });
  }, [heroVideos, failedVideoIds]);

  const canOfferDesktopVideo = !isMobile && !prefersReducedMotion && activeVideos.length > 0;
  const useVideoHero = canOfferDesktopVideo && videoEnabledByUser;

  const [currentVideoIdx, setCurrentVideoIdx] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (currentVideoIdx >= activeVideos.length) {
      setCurrentVideoIdx(0);
    }
  }, [activeVideos.length, currentVideoIdx]);

  const advanceVideo = useCallback(
    (nextIdx: number) => {
      if (activeVideos.length <= 1) return;
      const normalized = ((nextIdx % activeVideos.length) + activeVideos.length) % activeVideos.length;
      setCurrentVideoIdx(normalized);
    },
    [activeVideos.length]
  );

  useEffect(() => {
    if (!useVideoHero || activeVideos.length <= 1) return;
    const currentVid = activeVideos[currentVideoIdx];
    const customSecs = Number(currentVid?.displayDurationSeconds || 0);
    if (!customSecs || customSecs <= 0) return;

    const timer = window.setTimeout(() => {
      advanceVideo(currentVideoIdx + 1);
    }, Math.max(4, customSecs) * 1000);
    return () => window.clearTimeout(timer);
  }, [useVideoHero, activeVideos, currentVideoIdx, advanceVideo]);

  const handleVideoError = (videoId: string | undefined) => {
    if (!videoId) return;
    setFailedVideoIds((prev) => ({ ...prev, [videoId]: true }));
  };

  // Fallback & primary lightweight WebP hero banners
  const activeBanners = useMemo(() => {
    const enabled = banners
      .filter((b) => b.active && b.desktopImageUrl)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

    if (enabled.length > 0) return enabled;

    return [
      {
        id: 'fallback-settings-banner',
        title: settings.heroTitle || 'Book Your Rishikesh Adventure',
        subtitle: settings.heroSubtitle || 'Rafting, Bungee, Camping, Rooms & Bike Rental.',
        buttonText: 'Book Now',
        buttonDestination: 'book',
        desktopImageUrl: settings.heroImageUrl || '',
        desktopWidth: 1280,
        desktopHeight: 720,
        desktopAspectRatio: 1.7778,
        displayMode: 'responsive_cover' as const,
        priority: 1,
        active: true,
      },
    ];
  }, [banners, settings]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (currentIndex >= activeBanners.length) {
      setCurrentIndex(0);
    }
  }, [activeBanners.length, currentIndex]);

  useEffect(() => {
    if (useVideoHero || activeBanners.length <= 1 || isPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [useVideoHero, activeBanners.length, isPaused, prefersReducedMotion]);

  const current = activeBanners[currentIndex] || activeBanners[0];
  const rawImgSrc = isMobile && current.mobileImageUrl ? current.mobileImageUrl : current.desktopImageUrl;
  const imgSrc = resolveOptimizedAssetSrc(rawImgSrc);

  const title = current.title?.trim() || settings.heroTitle || 'Book Your Rishikesh Adventure';
  const subtitle = current.subtitle?.trim() || settings.heroSubtitle || 'Rafting, Bungee, Camping, Rooms & Bike Rental.';
  const whatsappUrl = buildWhatsAppLink(settings.whatsappNumber);

  const handlePrimaryCta = () => {
    const dest = (current.buttonDestination || '').trim();
    if (!dest || dest === 'book') {
      onQuickBook();
      return;
    }
    if (dest === 'services') {
      onExploreActivities();
      return;
    }
    if (dest.startsWith('service:')) {
      const slugOrId = dest.replace('service:', '');
      const matched = services.find((s) => s.id === slugOrId || s.slug === slugOrId);
      if (matched) {
        onNavigateDestination(dest);
        return;
      }
    }
    onNavigateDestination(dest);
  };

  const currentVideo = activeVideos[currentVideoIdx];

  return (
    <section
      className="relative bg-[#071B33] text-white overflow-hidden"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      aria-label="Riddhi Siddhi Yatra Club Hero"
    >
      {settings.bannerText?.trim() && (
        <div className="bg-[#F5B700] text-[#0B2545] px-4 py-1.5 text-center text-xs font-bold">
          {settings.bannerText}
        </div>
      )}

      <div className="relative w-full min-h-[340px] sm:min-h-[420px] lg:min-h-[480px] flex items-end bg-[#071B33]">
        {/* Background Layer: Instant WebP Banner (Default) OR Optional Desktop Muted Video */}
        {useVideoHero && currentVideo ? (
          <video
            ref={videoRef}
            key={currentVideo.id}
            src={currentVideo.videoUrl}
            poster={imgSrc || undefined}
            autoPlay
            muted
            playsInline
            loop={activeVideos.length === 1}
            preload="metadata"
            onEnded={() => {
              if (activeVideos.length > 1) advanceVideo(currentVideoIdx + 1);
            }}
            onError={() => handleVideoError(currentVideo.id)}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        ) : imgSrc ? (
          <img
            src={imgSrc}
            alt={title}
            width={1280}
            height={720}
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        ) : null}

        {/* Clean High-Contrast Readability Scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#071B33] via-[#0B2545]/60 to-[#071B33]/25 pointer-events-none" />

        {/* Optional Desktop Video Toggle (Zero video downloaded until user opts in) */}
        {canOfferDesktopVideo && (
          <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVideoEnabledByUser((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B2545]/85 hover:bg-[#0B2545] text-white border border-white/20 text-xs font-bold cursor-pointer transition-colors"
            >
              {useVideoHero ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-[#F5B700]" />
                  <span>Show Banner</span>
                </>
              ) : (
                <>
                  <Film className="w-3.5 h-3.5 text-[#F5B700]" />
                  <span>Play Video</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Carousel Prev/Next (only if multiple banners & banner mode active) */}
        {!useVideoHero && activeBanners.length > 1 && (
          <>
            <button
              type="button"
              onClick={() =>
                setCurrentIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length)
              }
              aria-label="Previous banner"
              className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#0B2545]/75 hover:bg-[#0B2545] text-white border border-white/20 flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setCurrentIndex((prev) => (prev + 1) % activeBanners.length)}
              aria-label="Next banner"
              className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#0B2545]/75 hover:bg-[#0B2545] text-white border border-white/20 flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {/* Foreground Content — Crisp & Action-First */}
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          <div className="max-w-2xl">
            <p className="text-xs font-bold text-[#F5B700] mb-1.5">
              Laxman Jhula, Rishikesh · {settings.ownerName || 'PREM SAGAR KUSHWAHA'}
            </p>
            <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.12]">
              {title}
            </h1>
            <p className="mt-2 text-sm sm:text-base text-slate-100/95 leading-snug max-w-xl">
              {subtitle}
            </p>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] font-bold text-sm hover:bg-[#ffca2c] active:scale-[0.98] transition-transform duration-150 shadow-md cursor-pointer"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>Book Your Adventure</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white font-bold text-sm hover:bg-[#1ebe5d] active:scale-[0.98] transition-transform duration-150 shadow-md"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp</span>
              </a>
            </div>

            {useVideoHero && activeVideos.length > 1 && (
              <div className="mt-4 flex items-center gap-2">
                {activeVideos.map((vid, idx) => (
                  <button
                    key={vid.id}
                    type="button"
                    onClick={() => advanceVideo(idx)}
                    aria-label={`Play video ${idx + 1}`}
                    className={`h-2 rounded-full cursor-pointer transition-all ${
                      idx === currentVideoIdx ? 'w-7 bg-[#F5B700]' : 'w-2 bg-white/40 hover:bg-white/75'
                    }`}
                  />
                ))}
              </div>
            )}

            {!useVideoHero && activeBanners.length > 1 && (
              <div className="mt-4 flex items-center gap-2">
                {activeBanners.map((b, idx) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`View banner ${idx + 1}`}
                    className={`h-2 rounded-full cursor-pointer transition-all ${
                      idx === currentIndex ? 'w-7 bg-[#F5B700]' : 'w-2 bg-white/40 hover:bg-white/75'
                    }`}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  aria-label={isPaused ? 'Resume slideshow' : 'Pause slideshow'}
                  className="ml-1 inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
