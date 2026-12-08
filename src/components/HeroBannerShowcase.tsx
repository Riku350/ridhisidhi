import React, { useEffect, useMemo, useState } from 'react';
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
import type { HeroBanner, ServiceItem, WebsiteSettings } from '../types/models';
import { buildWhatsAppLink } from '../lib/utils';

interface HeroBannerShowcaseProps {
  banners: HeroBanner[];
  settings: WebsiteSettings;
  services: ServiceItem[];
  onExploreActivities: () => void;
  onQuickBook: () => void;
  onNavigateDestination: (destination: string) => void;
}

export const HeroBannerShowcase: React.FC<HeroBannerShowcaseProps> = ({
  banners,
  settings,
  services,
  onExploreActivities,
  onQuickBook,
  onNavigateDestination,
}) => {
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
    if (activeBanners.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [activeBanners.length, isPaused]);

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
                    Laxman Jhula, Rishikesh • Trusted Travel & Adventure Desk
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
