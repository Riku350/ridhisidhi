import React from 'react';
import {
  ArrowRight,
  BedDouble,
  Bike,
  Bus,
  Compass,
  Flame,
  Mountain,
  Plane,
  Sparkles,
  Tent,
  Train,
  Waves,
  Zap,
} from 'lucide-react';
import type { ServiceItem, ServicePackage } from '../types/models';
import { formatINR } from '../lib/utils';

interface ExplorePageProps {
  services: ServiceItem[];
  packages: ServicePackage[];
  onBookService: (service: ServiceItem) => void;
  onOpenBikeRental: () => void;
  onOpenRooms: () => void;
}

interface ExploreTileConfig {
  key: string;
  label: string;
  subtitle: string;
  serviceMatchSlugs: string[];
  kind: 'service' | 'bike_rental';
  accentClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

const EXPLORE_TILES: ExploreTileConfig[] = [
  {
    key: 'rafting',
    label: 'Rafting',
    subtitle: 'Ganga whitewater rapids • Shivpuri & Marine Drive',
    serviceMatchSlugs: ['river-rafting', 'rafting'],
    kind: 'service',
    accentClass: 'bg-sky-50 text-sky-700 border-sky-200',
    icon: Waves,
  },
  {
    key: 'bungee',
    label: 'Bungee Jumping',
    subtitle: 'Himalayan gorge jump • Jump-master safety',
    serviceMatchSlugs: ['bungee-jumping', 'bungee'],
    kind: 'service',
    accentClass: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Zap,
  },
  {
    key: 'camping',
    label: 'Camping',
    subtitle: 'Riverside & forest camps with bonfire & meals',
    serviceMatchSlugs: ['camping', 'riverside-camping'],
    kind: 'service',
    accentClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: Tent,
  },
  {
    key: 'chardham',
    label: 'Chardham Yatra',
    subtitle: 'Yamunotri, Gangotri, Kedarnath & Badrinath',
    serviceMatchSlugs: ['chardham-yatra', 'chardham'],
    kind: 'service',
    accentClass: 'bg-orange-50 text-orange-700 border-orange-200',
    icon: Mountain,
  },
  {
    key: 'bike-rental',
    label: 'Bike & Scooty Rental',
    subtitle: 'Activa, NTorq, Classic 350 & Himalayan fleet',
    serviceMatchSlugs: [],
    kind: 'bike_rental',
    accentClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    icon: Bike,
  },
  {
    key: 'ganga-aarti',
    label: 'Ganga Aarti',
    subtitle: 'Guided Parmarth Niketan & Triveni Ghat twilight experience',
    serviceMatchSlugs: ['ganga-aarti', 'aarti'],
    kind: 'service',
    accentClass: 'bg-yellow-50 text-yellow-800 border-yellow-200',
    icon: Flame,
  },
  {
    key: 'local-guide',
    label: 'Local Guide',
    subtitle: 'Temples, waterfalls, cafes & Rishikesh local tours',
    serviceMatchSlugs: ['local-guide', 'guide', 'local-sightseeing'],
    kind: 'service',
    accentClass: 'bg-teal-50 text-teal-700 border-teal-200',
    icon: Compass,
  },
  {
    key: 'train-tickets',
    label: 'Train Tickets',
    subtitle: 'Fast train booking assistance across India',
    serviceMatchSlugs: ['train-ticket', 'train-tickets', 'train'],
    kind: 'service',
    accentClass: 'bg-blue-50 text-blue-700 border-blue-200',
    icon: Train,
  },
  {
    key: 'flight-tickets',
    label: 'Flight Tickets',
    subtitle: 'Domestic & Dehradun Jolly Grant flight support',
    serviceMatchSlugs: ['flight-ticket', 'flight-tickets', 'flight'],
    kind: 'service',
    accentClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    icon: Plane,
  },
  {
    key: 'bus-tickets',
    label: 'Bus Tickets',
    subtitle: 'Volvo AC & Sleeper buses • Delhi, Haridwar & Hills',
    serviceMatchSlugs: ['bus-ticket', 'bus-tickets', 'bus'],
    kind: 'service',
    accentClass: 'bg-purple-50 text-purple-700 border-purple-200',
    icon: Bus,
  },
];

export function ExplorePage({
  services,
  packages,
  onBookService,
  onOpenBikeRental,
  onOpenRooms,
}: ExplorePageProps) {
  const activeServices = services.filter((s) => s.active);

  const findMatchedService = (tile: ExploreTileConfig): ServiceItem | null => {
    for (const slug of tile.serviceMatchSlugs) {
      const exact = activeServices.find(
        (s) => s.slug.toLowerCase() === slug || s.id.toLowerCase() === slug,
      );
      if (exact) return exact;
    }
    for (const slug of tile.serviceMatchSlugs) {
      const partial = activeServices.find(
        (s) =>
          s.slug.toLowerCase().includes(slug) ||
          s.name.toLowerCase().includes(tile.label.toLowerCase().split(' ')[0]),
      );
      if (partial) return partial;
    }
    return null;
  };

  const getStartingPrice = (svc: ServiceItem | null): number => {
    if (!svc) return 0;
    const svcPkgs = packages.filter((p) => p.active && p.serviceId === svc.id && p.price > 0);
    if (svcPkgs.length > 0) {
      return Math.min(...svcPkgs.map((p) => p.price));
    }
    return svc.basePrice > 0 ? svc.basePrice : 0;
  };

  return (
    <div className="min-h-screen bg-[#F4F8FC] pb-16">
      {/* Compact App-Like Explore Header */}
      <section className="bg-[#0B2545] text-white pt-8 pb-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5B700]/20 text-[#F5B700] text-[11px] font-extrabold uppercase tracking-[0.18em]">
              <Sparkles className="w-3.5 h-3.5" />
              All Rishikesh Experiences
            </span>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold mt-2.5">
              Explore &amp; Book in Seconds
            </h1>
            <p className="text-xs sm:text-sm text-blue-100 mt-1.5 max-w-xl">
              Tap any adventure, spiritual yatra, bike rental, or ticket service below for instant, clutter-free booking.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenRooms}
            className="inline-flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-[#D99B16] hover:bg-[#c58a10] text-[#0B2545] font-display font-extrabold text-xs sm:text-sm shadow-md shrink-0 cursor-pointer"
          >
            <BedDouble className="w-4 h-4" />
            Looking for a Stay? Open Room Booking
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 10 Touch-Friendly Explore Service Cards */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 -mt-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {EXPLORE_TILES.map((tile) => {
            const Icon = tile.icon;
            const matched = tile.kind === 'service' ? findMatchedService(tile) : null;
            const startingPrice = getStartingPrice(matched);

            const handleClick = () => {
              if (tile.kind === 'bike_rental') {
                onOpenBikeRental();
                return;
              }
              if (matched) {
                onBookService(matched);
              } else if (activeServices[0]) {
                onBookService(activeServices[0]);
              }
            };

            return (
              <button
                key={tile.key}
                type="button"
                onClick={handleClick}
                className="group bg-white rounded-3xl border border-slate-200/80 p-5 text-left shadow-xs hover:shadow-xl hover:border-[#D99B16]/60 transition-all flex items-start gap-4 cursor-pointer"
              >
                <div
                  className={`w-13 h-13 rounded-2xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${tile.accentClass}`}
                >
                  <Icon className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0B2545] group-hover:text-[#D99B16] transition-colors">
                      {tile.label}
                    </h2>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0B2545] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {matched?.shortDescription || tile.subtitle}
                  </p>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-[#0B2545]">
                      {tile.kind === 'bike_rental'
                        ? 'Open Dedicated Rental Fleet'
                        : startingPrice > 0
                          ? `From ${formatINR(startingPrice)}`
                          : 'Quick Booking / Instant Quote'}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-[#F4F8FC] text-[#0B2545] text-[11px] font-bold group-hover:bg-[#0B2545] group-hover:text-white transition-colors">
                      {tile.kind === 'bike_rental' ? 'Explore' : 'Book'}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
