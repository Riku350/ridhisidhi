import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarDays,
  CarTaxiFront,
  Clock,
  Flame,
  Heart,
  Mountain,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import type { BungeeActivityItem, BungeeConfig } from '../types/models';
import { ASSET_IMAGES } from '../lib/defaults';
import { formatINR } from '../lib/utils';
import { SafeImage } from './SafeImage';

interface BungeeAdventureSectionProps {
  activities: BungeeActivityItem[];
  config: BungeeConfig;
  onBookActivity: (activity: BungeeActivityItem) => void;
  compactHomeMode?: boolean;
  onViewFullPage?: () => void;
}

export const BungeeAdventureSection: React.FC<BungeeAdventureSectionProps> = ({
  activities,
  config,
  onBookActivity,
  compactHomeMode = false,
  onViewFullPage,
}) => {
  const individualActivities = activities
    .filter((a) => a.active && a.category === 'individual')
    .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

  const comboPackages = activities
    .filter((a) => a.active && a.category === 'combo')
    .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

  const heroImg = config.heroImageUrl || ASSET_IMAGES.bungeeHero;

  return (
    <section
      id="bungee-adventure-combos"
      aria-labelledby="bungee-section-heading"
      className="relative overflow-hidden bg-[#071B33] text-white"
    >
      {/* 1. HIGH-IMPACT CINEMATIC BUNGEE HERO HEADER */}
      <div className="relative overflow-hidden border-b border-white/10">
        <div className="absolute inset-0">
          <SafeImage
            src={heroImg}
            alt="Bungee Jumping over Himalayan river valley in Rishikesh"
            className="w-full h-full object-cover object-center opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#071B33] via-[#071B33]/85 to-[#0B2545]/60" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071B33] via-transparent to-[#071B33]/40" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
          <div className="max-w-3xl">
            <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.2em] text-[#F97316]">
              Rishikesh Extreme Adventure Price List
            </p>
            <h2
              id="bungee-section-heading"
              className="mt-2 font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.1]"
            >
              BUNGEE JUMPING &amp; ADVENTURE COMBOS
            </h2>
            <p className="mt-3 text-sm sm:text-base lg:text-lg text-slate-200 leading-relaxed max-w-2xl">
              Experience Himalayan Bungee Jumping, Valley Rope Jump, and high-speed Flying Fox in Rishikesh with HD jump video and complimentary Tapovan cab pickup &amp; drop included.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm font-semibold text-[#F5B700]">
              <span className="inline-flex items-center gap-1.5">
                <Video className="w-4 h-4 text-[#F97316]" />
                Jump Video Included
              </span>
              <span aria-hidden="true" className="text-white/30">
                •
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CarTaxiFront className="w-4 h-4 text-[#F97316]" />
                Complimentary Tapovan Cab
              </span>
              <span aria-hidden="true" className="text-white/30">
                •
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-[#F97316]" />
                Open All 7 Days
              </span>
            </div>

            {compactHomeMode && onViewFullPage && (
              <div className="mt-6">
                <button
                  type="button"
                  onClick={onViewFullPage}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold transition cursor-pointer"
                >
                  View Full Adventure Page
                  <ArrowRight className="w-4 h-4 text-[#F5B700]" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. INDIVIDUAL ACTIVITIES GRID */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-14 space-y-14">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F97316]">
                01. Solo &amp; Signature Thrills
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                Individual Activities
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-300">
              All rates include HD video &amp; complimentary pickup/drop cab from Tapovan Office.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {individualActivities.map((item) => (
              <motion.article
                key={item.id}
                whileHover={{ y: -5 }}
                transition={{ duration: 0.2 }}
                className="group bg-white text-[#0B2545] rounded-2xl overflow-hidden border border-white/15 shadow-lg hover:shadow-2xl transition-shadow flex flex-col"
              >
                <div className="relative aspect-[4/3] w-full bg-[#0B2545] overflow-hidden">
                  <SafeImage
                    src={item.imageUrl || ASSET_IMAGES.bungeeHero}
                    alt={item.name}
                    fallbackTitle={item.name}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#071B33]/80 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2 text-white">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
                      {item.highlightLabel || 'Adventure Activity'}
                    </span>
                  </div>
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <h4 className="font-display text-lg font-extrabold text-[#0B2545] leading-snug">
                    {item.name}
                  </h4>

                  <p className="mt-2 text-xs text-slate-600 leading-relaxed flex-1">
                    {item.description}
                  </p>

                  {/* Video & Cab Included line */}
                  <div className="mt-4 pt-3.5 border-t border-slate-100 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#EA580C]">
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <span>Includes: {item.includesText || 'Video & Cab'}</span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#0B2545] tracking-tight">
                          {formatINR(item.price)}
                        </span>
                        <span className="ml-1.5 text-xs font-semibold text-slate-500">
                          {item.pricingType === 'couple' ? 'couple package' : 'per person'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onBookActivity(item)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EA580C] to-[#F97316] hover:from-[#dc4f09] hover:to-[#ea580c] text-white font-extrabold text-xs sm:text-sm tracking-wide shadow-md shadow-orange-900/20 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <span>BOOK NOW</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>

        {/* 3. SPECIAL ADVENTURE COMBO PACKAGES */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700] inline-flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-[#F97316]" />
                02. Maximum Value Combos
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                SPECIAL ADVENTURE COMBO PACKAGES
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-300">
              Bundle jumps &amp; Flying Fox together and save up to ₹2,500 per person.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {comboPackages.map((combo, idx) => {
              const isCouple = combo.pricingType === 'couple';
              const isMarqueeTriple =
                comboPackages.length === 5 && idx === comboPackages.length - 1;

              return (
                <motion.article
                  key={combo.id}
                  whileHover={{ y: -5 }}
                  transition={{ duration: 0.2 }}
                  className={`group rounded-2xl overflow-hidden border transition-all flex ${
                    isMarqueeTriple
                      ? 'lg:col-span-2 flex-col sm:flex-row bg-gradient-to-br from-[#0F2F57] via-[#134074] to-[#0B2545] text-white border-[#F5B700]/45 shadow-xl'
                      : 'flex-col bg-[#0E2B4F] text-white border-white/15 hover:border-[#F5B700]/50 shadow-lg'
                  }`}
                >
                  <div
                    className={`relative bg-[#071B33] overflow-hidden shrink-0 ${
                      isMarqueeTriple ? 'aspect-[16/10] sm:aspect-auto sm:w-5/12' : 'aspect-[16/10] w-full'
                    }`}
                  >
                    <SafeImage
                      src={combo.imageUrl || ASSET_IMAGES.bungeeHero}
                      alt={combo.name}
                      fallbackTitle={combo.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#071B33]/85 via-transparent to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#F5B700]">
                        {isCouple ? (
                          <Heart className="w-3.5 h-3.5 text-[#F97316]" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                        )}
                        {combo.highlightLabel || (isCouple ? 'Couple Special' : 'Adventure Combo')}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between">
                    <div>
                      <h4 className="font-display text-lg sm:text-xl font-extrabold text-white leading-snug">
                        {combo.name}
                      </h4>
                      <p className="mt-2 text-xs sm:text-sm text-slate-200 leading-relaxed">
                        {combo.description}
                      </p>

                      {isCouple && (
                        <div className="mt-3 p-2.5 rounded-xl bg-white/10 border border-[#F5B700]/30 text-xs text-[#F5B700] font-semibold flex items-center gap-2">
                          <Users className="w-4 h-4 shrink-0" />
                          <span>Total price is for the Couple Package (2 guests) — not per person.</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-5 pt-4 border-t border-white/12 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F5B700]">
                          <Video className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>Includes: {combo.includesText || 'Video & Cab'}</span>
                        </div>

                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                            {formatINR(combo.price)}
                          </span>
                          <span className="text-xs font-semibold text-slate-300">
                            {isCouple ? 'couple package' : 'per person'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onBookActivity(combo)}
                        className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] text-[#0B2545] font-extrabold text-xs sm:text-sm tracking-wide shadow-md active:scale-[0.98] transition-all cursor-pointer"
                      >
                        <span>BOOK NOW</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </div>

        {/* 4. IMPORTANT INFORMATION SECTION */}
        <div className="rounded-3xl bg-white text-[#0B2545] border border-slate-200 overflow-hidden shadow-xl">
          <div className="bg-gradient-to-r from-[#EA580C] via-[#F97316] to-[#D99B16] px-6 py-3.5 flex items-center justify-between gap-3 text-white">
            <div className="flex items-center gap-2 font-display font-extrabold text-sm sm:text-base tracking-wide">
              <Mountain className="w-5 h-5" />
              <span>IMPORTANT INFORMATION FOR JUMPERS</span>
            </div>
            <span className="text-xs font-bold text-white/95 hidden sm:inline">
              Tapovan Office → Jump Site
            </span>
          </div>

          <div className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            {/* Pickup & Drop */}
            <div className="space-y-2.5 pt-2 lg:pt-0">
              <div className="flex items-center gap-2.5 text-[#0B2545]">
                <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] text-[#EA580C] flex items-center justify-center shrink-0">
                  <CarTaxiFront className="w-5 h-5" />
                </span>
                <h4 className="font-display font-extrabold text-sm sm:text-base tracking-tight">
                  {config.pickupHeadline || 'COMPLIMENTARY PICKUP & DROP'}
                </h4>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {config.pickupDetails ||
                  'Pickup and drop cab service is complimentary from Tapovan Office to the Jump Site.'}
              </p>
            </div>

            {/* Cab Departure Timings */}
            <div className="space-y-3 pt-5 lg:pt-0 lg:pl-8">
              <div className="flex items-center gap-2.5 text-[#0B2545]">
                <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#0B2545] flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5 text-[#D99B16]" />
                </span>
                <h4 className="font-display font-extrabold text-sm sm:text-base tracking-tight">
                  CAB DEPARTURE TIMINGS
                </h4>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {config.cabDepartureSlots.map((slot) => (
                  <div
                    key={slot}
                    className="px-3 py-2 rounded-xl bg-[#F4F8FC] border border-blue-100 font-mono-tabular text-xs sm:text-sm font-extrabold text-[#0B2545] text-center"
                  >
                    {slot}
                  </div>
                ))}
              </div>
            </div>

            {/* Open All Seven Days */}
            <div className="space-y-2.5 pt-5 lg:pt-0 lg:pl-8">
              <div className="flex items-center gap-2.5 text-[#0B2545]">
                <span className="w-10 h-10 rounded-xl bg-[#FEFCE8] text-[#B45309] flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </span>
                <h4 className="font-display font-extrabold text-sm sm:text-base tracking-tight">
                  {config.openDaysHeadline || 'OPEN ALL SEVEN DAYS'}
                </h4>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {config.openDaysDetails ||
                  'The activity is available seven days a week, subject to actual availability and weather/operator conditions.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
