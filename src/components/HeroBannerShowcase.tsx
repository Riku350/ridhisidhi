import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Compass,
  MessageCircle,
  Pause,
  Play,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { HeroBanner, HeroVideo, ServiceItem, WebsiteSettings } from '../types/models';
import { buildWhatsAppLink } from '../lib/utils';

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
  // ── 1. Active Video Playlist (Primary first, then Display Order) ──
  const [failedVideoIds, setFailedVideoIds] = useState<Record<string, boolean>>({});

  const activeVideos = useMemo(() => {
    return [...heroVideos]
      .filter((v) => v.active && Boolean(v.videoUrl) && !failedVideoIds[v.id])
      .sort((a, b) => {
        if (a.isHomepagePrimary && !b.isHomepagePrimary) return -1;
        if (!a.isHomepagePrimary && b.isHomepagePrimary) return 1;
        return (a.displayOrder ?? 99) - (b.displayOrder ?? 99);
      });
  }, [heroVideos, failedVideoIds]);

  const useVideoHero = activeVideos.length > 0;

  // Dual-buffer video state for zero-black-screen seamless looping
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [slotIndexes, setSlotIndexes] = useState<[number, number]>([0, 1]);
  const [currentVideoIdx, setCurrentVideoIdx] = useState(0);
  const videoRefA = useRef<HTMLVideoElement | null>(null);
  const videoRefB = useRef<HTMLVideoElement | null>(null);

  // Sync slot indexes when playlist changes
  useEffect(() => {
    if (activeVideos.length === 0) return;
    setCurrentVideoIdx(0);
    setActiveSlot(0);
    setSlotIndexes([0, activeVideos.length > 1 ? 1 : 0]);
  }, [activeVideos.length]);

  const advanceToVideoIndex = useCallback(
    (nextIdx: number) => {
      if (activeVideos.length <= 1) return;
      const normalized = ((nextIdx % activeVideos.length) + activeVideos.length) % activeVideos.length;
      const incomingSlot: 0 | 1 = activeSlot === 0 ? 1 : 0;
      const incomingRef = incomingSlot === 0 ? videoRefA.current : videoRefB.current;

      setSlotIndexes((prev) => {
        const updated: [number, number] = [...prev];
        updated[incomingSlot] = normalized;
        return updated;
      });

      // Start playback of the incoming video smoothly before crossfade completes
      window.setTimeout(() => {
        if (incomingRef) {
          try {
            incomingRef.currentTime = 0;
            const playPromise = incomingRef.play();
            if (playPromise && typeof playPromise.catch === 'function') {
              playPromise.catch(() => {});
            }
          } catch {
            // Autoplay fallback handled silently
          }
        }
        setActiveSlot(incomingSlot);
        setCurrentVideoIdx(normalized);

        // Preload the video after next into the now-inactive slot after crossfade finishes
        const afterNext = (normalized + 1) % activeVideos.length;
        window.setTimeout(() => {
          setSlotIndexes((prev) => {
            const updated: [number, number] = [...prev];
            updated[activeSlot] = afterNext;
            return updated;
          });
        }, 800);
      }, 60);
    },
    [activeSlot, activeVideos.length]
  );

  // Timer-based rotation if admin configured displayDurationSeconds > 0
  useEffect(() => {
    if (!useVideoHero || activeVideos.length <= 1) return;
    const currentVid = activeVideos[currentVideoIdx];
    const customSecs = Number(currentVid?.displayDurationSeconds || 0);
    if (!customSecs || customSecs <= 0) return;

    const timer = window.setTimeout(() => {
      advanceToVideoIndex(currentVideoIdx + 1);
    }, Math.max(4, customSecs) * 1000);

    return () => window.clearTimeout(timer);
  }, [useVideoHero, activeVideos, currentVideoIdx, advanceToVideoIndex]);

  // Ensure continuous 24/7 playback resumes after tab switch / mobile wake
  useEffect(() => {
    if (!useVideoHero) return;
    const ensurePlaying = () => {
      if (document.visibilityState !== 'visible') return;
      const activeEl = activeSlot === 0 ? videoRefA.current : videoRefB.current;
      if (activeEl && activeEl.paused) {
        activeEl.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', ensurePlaying);
    return () => document.removeEventListener('visibilitychange', ensurePlaying);
  }, [useVideoHero, activeSlot]);

  const handleVideoError = (videoId: string | undefined) => {
    if (!videoId) return;
    setFailedVideoIds((prev) => ({ ...prev, [videoId]: true }));
  };

  // ── 2. Fallback Adaptive Hero Banners ──
  const activeBanners = useMemo(() => {
    const enabled = banners
      .filter((b) => b.active && b.desktopImageUrl)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

    if (enabled.length > 0) return enabled;

    return [
      {
        id: 'fallback-settings-banner',
        title: settings.heroTitle,
        subtitle: settings.heroSubtitle,
        buttonText: 'Explore Activities',
        buttonDestination: 'services',
        desktopImageUrl: settings.heroImageUrl || '',
        desktopWidth: 1600,
        desktopHeight: 900,
        desktopAspectRatio: 1.7778,
        displayMode: 'fit_full' as const,
        priority: 1,
        active: true,
      },
    ];
  }, [banners, settings]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isPaused, setIsPaused] = useState(false);
  const [liveDims, setLiveDims] = useState<Record<string, { w: number; h: number }>>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const handleChange = () => setIsMobile(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (currentIndex >= activeBanners.length) {
      setCurrentIndex(0);
    }
  }, [activeBanners.length, currentIndex]);

  useEffect(() => {
    if (useVideoHero || activeBanners.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [useVideoHero, activeBanners.length, isPaused]);

  const current = activeBanners[currentIndex] || activeBanners[0];
  const useMobileImg = isMobile && Boolean(current.mobileImageUrl);
  const imgSrc = useMobileImg ? current.mobileImageUrl! : current.desktopImageUrl;
  const dimKey = `${current.id}_${useMobileImg ? 'm' : 'd'}`;
  const detected = liveDims[dimKey];

  const natW = detected?.w || (useMobileImg ? current.mobileWidth : current.desktopWidth) || 1600;
  const natH = detected?.h || (useMobileImg ? current.mobileHeight : current.desktopHeight) || 900;
  const aspectRatio = natW > 0 && natH > 0 ? natW / natH : 16 / 9;

  const title = current.title?.trim() || settings.heroTitle;
  const subtitle = current.subtitle?.trim() || settings.heroSubtitle;
  const whatsappUrl = buildWhatsAppLink(settings.whatsappNumber);

  const handlePrimaryCta = () => {
    const dest = (current.buttonDestination || '').trim();
    if (!dest || dest === 'services') {
      onExploreActivities();
      return;
    }
    if (dest === 'book') {
      onQuickBook();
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

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const el = e.currentTarget;
    if (el.naturalWidth > 0 && el.naturalHeight > 0) {
      setLiveDims((prev) => {
        const existing = prev[dimKey];
        if (existing && existing.w === el.naturalWidth && existing.h === el.naturalHeight) {
          return prev;
        }
        return { ...prev, [dimKey]: { w: el.naturalWidth, h: el.naturalHeight } };
      });
    }
  };

  const isCoverMode = current.displayMode === 'responsive_cover';
  const isNaturalMode = current.displayMode === 'natural_aspect';

  // ── 3. RENDER: 24/7 LOOPING HOMEPAGE VIDEO HERO ──
  if (useVideoHero) {
    const videoA = activeVideos[slotIndexes[0] % activeVideos.length];
    const videoB = activeVideos[slotIndexes[1] % activeVideos.length];
    const isSingleVideo = activeVideos.length === 1;
    const posterImage = current.desktopImageUrl || settings.heroImageUrl || undefined;

    return (
      <section
        className="relative bg-[#071B33] text-white overflow-hidden"
        aria-label="Rishikesh 24/7 Featured Video Showcase"
      >
        {settings.bannerText?.trim() && (
          <div className="bg-gradient-to-r from-[#D99B16] via-[#F5B700] to-[#D99B16] text-[#0B2545] px-4 py-1.5 text-center text-xs sm:text-sm font-semibold tracking-wide relative z-20">
            {settings.bannerText}
          </div>
        )}

        <div className="relative w-full min-h-[440px] sm:min-h-[520px] lg:min-h-[600px] flex items-end overflow-hidden bg-[#071B33]">
          {/* Dual-buffer seamless looping videos (zero black-screen gap) */}
          {videoA && (
            <video
              ref={videoRefA}
              key={isSingleVideo ? `single-${videoA.id}` : `slotA-${videoA.id}`}
              src={videoA.videoUrl}
              poster={posterImage}
              autoPlay
              muted
              playsInline
              loop={isSingleVideo}
              preload="auto"
              onEnded={() => {
                if (!isSingleVideo && activeSlot === 0) {
                  advanceToVideoIndex(currentVideoIdx + 1);
                }
              }}
              onError={() => handleVideoError(videoA.id)}
              className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ${
                activeSlot === 0 ? 'opacity-100 z-[1]' : 'opacity-0 z-0 pointer-events-none'
              }`}
            />
          )}

          {!isSingleVideo && videoB && (
            <video
              ref={videoRefB}
              key={`slotB-${videoB.id}`}
              src={videoB.videoUrl}
              poster={posterImage}
              autoPlay={activeSlot === 1}
              muted
              playsInline
              loop={false}
              preload="auto"
              onEnded={() => {
                if (activeSlot === 1) {
                  advanceToVideoIndex(currentVideoIdx + 1);
                }
              }}
              onError={() => handleVideoError(videoB.id)}
              className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ${
                activeSlot === 1 ? 'opacity-100 z-[1]' : 'opacity-0 z-0 pointer-events-none'
              }`}
            />
          )}

          {/* Royal Navy cinematic readability gradient scrim */}
          <div className="absolute inset-0 z-[2] bg-gradient-to-t from-[#071B33] via-[#0B2545]/55 to-[#071B33]/30 pointer-events-none" />

          {/* Hero Foreground Copy & Primary Actions */}
          <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-16">
            <div className="max-w-3xl">
              <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.2em] text-[#F5B700] mb-2.5">
                Rishikesh, Uttarakhand • Managed by {settings.ownerName || 'PREM SAGAR KUSHWAHA'}
              </p>
              <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.12] drop-shadow-sm">
                {settings.heroTitle || title}
              </h1>
              <p className="mt-3 text-sm sm:text-base lg:text-lg text-slate-100/95 leading-relaxed max-w-2xl drop-shadow-xs">
                {settings.heroSubtitle || subtitle}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onExploreActivities}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] font-bold text-sm hover:bg-[#ffca2c] active:scale-[0.98] transition-all shadow-lg shadow-black/25 cursor-pointer"
                >
                  <Compass className="w-4 h-4" />
                  <span>Explore Activities</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onQuickBook}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-white text-[#0B2545] font-bold text-sm hover:bg-slate-100 active:scale-[0.98] transition-all shadow-md cursor-pointer"
                >
                  <CalendarCheck className="w-4 h-4 text-[#0B2545]" />
                  <span>Book Your Experience</span>
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white font-bold text-sm hover:bg-[#1ebe5d] active:scale-[0.98] transition-all shadow-md"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp Us</span>
                </a>
              </div>

              {/* Subtle multi-video playlist switcher dots */}
              {activeVideos.length > 1 && (
                <div className="mt-6 flex items-center gap-2">
                  {activeVideos.map((vid, idx) => (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => advanceToVideoIndex(idx)}
                      aria-label={`Play video ${idx + 1}: ${vid.title}`}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        idx === currentVideoIdx
                          ? 'w-8 bg-[#F5B700]'
                          : 'w-2 bg-white/40 hover:bg-white/75'
                      }`}
                    />
                  ))}
                  <span className="ml-2 text-[11px] font-semibold text-slate-200/90 tabular-nums">
                    {currentVideoIdx + 1} / {activeVideos.length}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  // ── 4. RENDER: ADAPTIVE HERO BANNER (DEFAULT FALLBACK) ──
  return (
    <section
      className="relative bg-[#071B33] text-white overflow-hidden"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      aria-label="Featured Rishikesh Hero Banner"
    >
      {/* Top Announcement Ribbon (when configured by Admin) */}
      {settings.bannerText?.trim() && (
        <div className="bg-gradient-to-r from-[#D99B16] via-[#F5B700] to-[#D99B16] text-[#0B2545] px-4 py-1.5 text-center text-xs sm:text-sm font-semibold tracking-wide">
          {settings.bannerText}
        </div>
      )}

      {isCoverMode ? (
        /* MODE: RESPONSIVE COVER — full-bleed cover with Royal Navy readability scrim */
        <div className="relative w-full min-h-[420px] sm:min-h-[480px] lg:min-h-[560px] flex items-end">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${current.id}-cover`}
              initial={{ opacity: 0.25 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0.25 }}
              transition={{ duration: 0.35 }}
              className="absolute inset-0"
            >
              {imgSrc && (
                <img
                  src={imgSrc}
                  alt={title}
                  onLoad={handleImageLoad}
                  className="w-full h-full object-cover object-center"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#071B33] via-[#0B2545]/60 to-[#071B33]/25" />
            </motion.div>
          </AnimatePresence>

          <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
            <div className="max-w-3xl">
              <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.2em] text-[#F5B700] mb-2.5">
                Rishikesh, Uttarakhand • Managed by {settings.ownerName || 'PREM SAGAR KUSHWAHA'}
              </p>
              <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
                {title}
              </h1>
              <p className="mt-3 text-sm sm:text-base lg:text-lg text-slate-200 leading-relaxed max-w-2xl">
                {subtitle}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryCta}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] font-bold text-sm hover:bg-[#ffca2c] active:scale-[0.98] transition-all shadow-lg shadow-black/25 cursor-pointer"
                >
                  <Compass className="w-4 h-4" />
                  <span>{current.buttonText?.trim() || 'Explore Activities'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onQuickBook}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-white text-[#0B2545] font-bold text-sm hover:bg-slate-100 active:scale-[0.98] transition-all shadow-md cursor-pointer"
                >
                  <CalendarCheck className="w-4 h-4 text-[#0B2545]" />
                  <span>Book Your Experience</span>
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white font-bold text-sm hover:bg-[#1ebe5d] active:scale-[0.98] transition-all shadow-md"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp Us</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* MODE: FIT FULL (DEFAULT) OR NATURAL ASPECT — ZERO CROPPING FOR ANY IMAGE DIMENSIONS */
        <div className="w-full">
          <div className="relative w-full bg-[#071B33] flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${current.id}-${useMobileImg ? 'm' : 'd'}`}
                initial={{ opacity: 0.25 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0.25 }}
                transition={{ duration: 0.35 }}
                className="w-full flex items-center justify-center"
                style={
                  isNaturalMode
                    ? undefined
                    : {
                        aspectRatio: aspectRatio < 0.85 && !isMobile ? undefined : `${natW} / ${natH}`,
                        maxHeight: isMobile ? '78vh' : '72vh',
                      }
                }
              >
                {imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={title}
                    onLoad={handleImageLoad}
                    className={
                      isNaturalMode
                        ? 'w-full h-auto block mx-auto'
                        : 'w-full h-full max-h-[78vh] md:max-h-[72vh] object-contain block mx-auto'
                    }
                  />
                ) : (
                  <div className="w-full h-64 bg-gradient-to-br from-[#0B2545] to-[#134074]" />
                )}
              </motion.div>
            </AnimatePresence>

            {/* Carousel Controls overlaid on banner frame only if multiple banners */}
            {activeBanners.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous banner"
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#0B2545]/80 hover:bg-[#0B2545] text-white border border-white/20 flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next banner"
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#0B2545]/80 hover:bg-[#0B2545] text-white border border-white/20 flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Crisp Royal Navy & Golden Yellow Hero Command Bar beneath the full uncropped banner */}
          <div className="bg-gradient-to-b from-[#0B2545] to-[#081D38] border-t border-white/10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                <div className="max-w-3xl">
                  <p className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                    Laxman Jhula, Rishikesh • Trusted Travel &amp; Adventure Desk
                  </p>
                  <h1 className="mt-1.5 font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight">
                    {title}
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-200 leading-relaxed">
                    {subtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrimaryCta}
                    className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] font-bold text-sm hover:bg-[#ffca2c] active:scale-[0.98] transition-all shadow-md cursor-pointer"
                  >
                    <Compass className="w-4 h-4" />
                    <span>{current.buttonText?.trim() || 'Explore Activities'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onQuickBook}
                    className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-white text-[#0B2545] font-bold text-sm hover:bg-slate-100 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <CalendarCheck className="w-4 h-4" />
                    <span>Book Your Experience</span>
                  </button>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#25D366] text-white font-bold text-sm hover:bg-[#1ebe5d] active:scale-[0.98] transition-all"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>WhatsApp Us</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-banner Slide Indicators & Controls */}
      {activeBanners.length > 1 && (
        <div className="bg-[#06162B] border-t border-white/10 py-2.5 px-4">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              {activeBanners.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  aria-label={`View banner ${idx + 1}`}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === currentIndex
                      ? 'w-8 bg-[#F5B700]'
                      : 'w-2 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
              <span className="ml-2 text-xs text-slate-300 tabular-nums">
                {currentIndex + 1} / {activeBanners.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 transition cursor-pointer"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{isPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrev}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 cursor-pointer"
                aria-label="Previous slide"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 cursor-pointer"
                aria-label="Next slide"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
