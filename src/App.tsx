import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BedDouble,
  Bike,
  Check,
  CheckCircle2,
  Compass,
  HeartHandshake,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Mountain,
  PackageCheck,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  UserCheck,
  Users,
  Waves,
} from 'lucide-react';
import {
  ASSET_IMAGES,
  DEFAULT_BANNERS,
  DEFAULT_GALLERY_ITEMS,
  DEFAULT_ROOMS_TEMPLATES,
  DEFAULT_SERVICES_STRUCTURE,
  DEFAULT_SETTINGS,
} from './lib/defaults';
import { fetchPublicSiteData } from './lib/firestoreService';
import { fetchPublicBikeRentalData } from './lib/bikeRentalService';
import {
  fetchPublicRoomData,
  getEnabledFacilityLabels,
  ROOM_CATEGORY_LABELS,
} from './lib/roomService';
import {
  DEFAULT_BUNGEE_ACTIVITIES,
  DEFAULT_BUNGEE_CONFIG,
  fetchPublicBungeeData,
} from './lib/bungeeService';
import type {
  BungeeActivityItem,
  BungeeConfig,
  GalleryPhoto,
  HeroBanner,
  HeroVideo,
  Offer,
  RentalDateLock,
  RentalVehicle,
  RoomDateAllocation,
  RoomItem,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from './types/models';
import { buildTelLink, buildWhatsAppLink, formatINR, pricingUnitLabel } from './lib/utils';
import {
  type ActiveRoute,
  FloatingContactActions,
  MobileBottomNav,
  SiteFooter,
  SiteHeader,
} from './components/SiteChrome';
import { HeroBannerShowcase } from './components/HeroBannerShowcase';
import { SafeImage } from './components/SafeImage';
import {
  ServiceCard,
  ServiceCatalog,
  ServiceDetailModal,
} from './components/ServiceCatalog';
import { BungeeAdventureSection } from './components/BungeeAdventureSection';
import { BungeeBookingModal } from './components/BungeeBookingModal';
import { BookingModal } from './components/BookingModal';
import { ExplorePage } from './components/ExplorePage';
import { TrackBookingPage } from './components/TrackBookingPage';
import { ContactAndAboutPage, GallerySection } from './components/GalleryAndPages';
import { BikeRentalPage } from './components/bikeRental/BikeRentalPage';
import { RoomBookingPage } from './components/rooms/RoomBookingPage';
import { AdminPortal } from './components/admin/AdminPortal';
import { useToast } from './components/Toast';

const VALID_ROUTES: ActiveRoute[] = [
  'home',
  'explore',
  'rooms',
  'bike-rental',
  'activities',
  'chardham',
  'travel',
  'gallery',
  'track',
  'contact',
  'about',
  'privacy',
  'terms',
  'refund',
  'admin',
];

function parseInitialRoute(): ActiveRoute {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if ((VALID_ROUTES as string[]).includes(hash)) return hash as ActiveRoute;
  const pathSeg = window.location.pathname.replace(/^\/+/, '').split('/')[0].toLowerCase();
  if ((VALID_ROUTES as string[]).includes(pathSeg)) return pathSeg as ActiveRoute;
  return 'home';
}

const RISHIKESH_HIGHLIGHTS = [
  {
    title: 'Laxman Jhula & Ram Jhula',
    subtitle: 'Iconic Suspension Bridges & Ashram Ghats',
    description:
      'Start your journey right near Anand Dham Ashram & Paidal Marg — walking distance from cafes, temples, and sacred ghats.',
    icon: MapPin,
  },
  {
    title: 'Shivpuri to NIM Beach Rapids',
    subtitle: 'Grade II–IV Ganga White-Water Rafting',
    description:
      'Experience Roller Coaster, Golf Course, and Clubhouse rapids guided by certified Rishikesh river instructors.',
    icon: Waves,
  },
  {
    title: 'Mohanchatti Adventure Valley',
    subtitle: 'India’s Highest Fixed-Platform Bungee',
    description:
      'Tucked into forested Himalayan foothills just outside Rishikesh for unforgettable bungee jumps and valley views.',
    icon: Mountain,
  },
  {
    title: 'Triveni & Parmarth Ganga Aarti',
    subtitle: 'Sacred Evening Lamps & Vedic Chants',
    description:
      'Witness serene sunset rituals along Mother Ganga with guided local transfers and spiritual heritage walks.',
    icon: Sparkles,
  },
];

export default function App() {
  const { notify } = useToast();
  const [route, setRoute] = useState<ActiveRoute>(parseInitialRoute);
  const [loadingSite, setLoadingSite] = useState(true);
  const [settings, setSettings] = useState<WebsiteSettings>(DEFAULT_SETTINGS);
  const [banners, setBanners] = useState<HeroBanner[]>(DEFAULT_BANNERS);
  const [heroVideos, setHeroVideos] = useState<HeroVideo[]>([]);
  const [services, setServices] = useState<ServiceItem[]>(DEFAULT_SERVICES_STRUCTURE);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [gallery, setGallery] = useState<GalleryPhoto[]>(DEFAULT_GALLERY_ITEMS);
  const [hasDbServices, setHasDbServices] = useState(false);
  const [rentalVehicles, setRentalVehicles] = useState<RentalVehicle[]>([]);
  const [rentalDateLocks, setRentalDateLocks] = useState<RentalDateLock[]>([]);
  const [loadingRentals, setLoadingRentals] = useState(true);
  const [bikeRentalLoadError, setBikeRentalLoadError] = useState('');
  const [rooms, setRooms] = useState<RoomItem[]>(DEFAULT_ROOMS_TEMPLATES);
  const [roomAllocations, setRoomAllocations] = useState<RoomDateAllocation[]>([]);
  const [selectedRoomFromHome, setSelectedRoomFromHome] = useState<string | null>(null);
  const [bungeeActivities, setBungeeActivities] =
    useState<BungeeActivityItem[]>(DEFAULT_BUNGEE_ACTIVITIES);
  const [bungeeConfig, setBungeeConfig] = useState<BungeeConfig>(DEFAULT_BUNGEE_CONFIG);
  const [bookingBungeeActivity, setBookingBungeeActivity] = useState<BungeeActivityItem | null>(
    null
  );

  const [inspectingService, setInspectingService] = useState<ServiceItem | null>(null);
  const [bookingContext, setBookingContext] = useState<{
    service: ServiceItem;
    pkg: ServicePackage | null;
  } | null>(null);

  const [trackPrefill, setTrackPrefill] = useState<{ bookingId: string; mobile: string }>({
    bookingId: '',
    mobile: '',
  });

  const refreshRentalData = useCallback(async () => {
    setLoadingRentals(true);
    try {
      const rentalData = await fetchPublicBikeRentalData();
      setRentalVehicles(rentalData.vehicles);
      setRentalDateLocks(rentalData.dateLocks);
      setBikeRentalLoadError(rentalData.loadError || '');
    } catch (err) {
      console.error('Failed to load bike rental data:', err);
      setBikeRentalLoadError('Unable to load live vehicle availability right now. Please tap Retry or contact us.');
    } finally {
      setLoadingRentals(false);
    }
  }, []);

  const refreshRoomData = useCallback(async () => {
    try {
      const roomData = await fetchPublicRoomData();
      setRooms(roomData.rooms);
      setRoomAllocations(roomData.allocations);
    } catch (err) {
      console.error('Failed to load room booking data:', err);
    }
  }, []);

  const refreshBungeeData = useCallback(async () => {
    try {
      const bungeeData = await fetchPublicBungeeData();
      setBungeeActivities(bungeeData.activities);
      setBungeeConfig(bungeeData.config);
    } catch (err) {
      console.error('Failed to load Bungee Jumping price list:', err);
    }
  }, []);

  const refreshSiteData = useCallback(async () => {
    try {
      const [data, rentalData, roomData, bungeeData] = await Promise.all([
        fetchPublicSiteData(),
        fetchPublicBikeRentalData(),
        fetchPublicRoomData(),
        fetchPublicBungeeData(),
      ]);
      setSettings(data.settings);
      setBanners(data.banners);
      setHeroVideos(data.heroVideos || []);
      setServices(data.services);
      setPackages(data.packages);
      setOffers(data.offers);
      setGallery(data.gallery);
      setHasDbServices(data.hasDbServices);
      setRentalVehicles(rentalData.vehicles);
      setRentalDateLocks(rentalData.dateLocks);
      setBikeRentalLoadError(rentalData.loadError || '');
      setRooms(roomData.rooms);
      setRoomAllocations(roomData.allocations);
      setBungeeActivities(bungeeData.activities);
      setBungeeConfig(bungeeData.config);
    } catch (err) {
      console.error('Failed to load live site data from Firestore:', err);
    } finally {
      setLoadingSite(false);
      setLoadingRentals(false);
    }
  }, []);

  useEffect(() => {
    void refreshSiteData();
  }, [refreshSiteData]);

  useEffect(() => {
    const onHashChange = () => setRoute(parseInitialRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (nextRoute: ActiveRoute) => {
    setRoute(nextRoute);
    window.location.hash = nextRoute === 'home' ? '' : nextRoute;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBooking = (service?: ServiceItem, pkg: ServicePackage | null = null) => {
    const activeList = services.filter((s) => s.active);
    const target = service || activeList[0] || services[0];
    if (!target) return;
    setBookingContext({ service: target, pkg });
  };

  const handleTrackRedirect = (bookingId: string, mobile: string) => {
    setBookingContext(null);
    setTrackPrefill({ bookingId, mobile });
    navigate('track');
  };

  const handleBannerDestination = (dest: string) => {
    if (dest === 'services' || dest === 'adventure') {
      navigate('activities');
      return;
    }
    if (dest === 'spiritual') {
      navigate('chardham');
      return;
    }
    if (dest === 'transport') {
      navigate('travel');
      return;
    }
    if (dest === 'book') {
      openBooking();
      return;
    }
    if (dest.startsWith('service:')) {
      const targetId = dest.replace('service:', '');
      const matched = services.find((s) => s.id === targetId || s.slug === targetId);
      if (matched) {
        setInspectingService(matched);
        return;
      }
    }
    if ((VALID_ROUTES as string[]).includes(dest)) {
      navigate(dest as ActiveRoute);
    } else {
      navigate('activities');
    }
  };

  const adventureServices = useMemo(
    () => services.filter((s) => s.active && s.category === 'adventure'),
    [services]
  );
  const spiritualServices = useMemo(
    () => services.filter((s) => s.active && s.category === 'spiritual'),
    [services]
  );
  const transportServices = useMemo(
    () => services.filter((s) => s.active && s.category === 'transport'),
    [services]
  );
  const activePackages = useMemo(() => packages.filter((p) => p.active), [packages]);
  const activeOffers = useMemo(() => offers.filter((o) => o.active), [offers]);
  const customerExperiencePhotos = useMemo(() => {
    const tagged = gallery.filter((g) => g.category === 'customer_experience');
    return tagged.length > 0 ? tagged : gallery.slice(0, 3);
  }, [gallery]);

  if (route === 'admin') {
    return (
      <AdminPortal
        settings={settings}
        banners={banners}
        heroVideos={heroVideos}
        services={services}
        packages={packages}
        offers={offers}
        gallery={gallery}
        hasDbServices={hasDbServices}
        onRefreshSite={refreshSiteData}
        onRefreshRentals={refreshRentalData}
        onRefreshRooms={refreshRoomData}
        onRefreshBungee={refreshBungeeData}
        onExitAdmin={() => navigate('home')}
      />
    );
  }

  const ownerName = settings.ownerName?.trim() || 'PREM SAGAR KUSHWAHA';

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F8FC] text-[#0B2545]">
      <SiteHeader
        settings={settings}
        activeRoute={route}
        onNavigate={navigate}
        onQuickBook={() => openBooking()}
      />

      {loadingSite && (
        <div className="bg-white border-b border-slate-200 px-4 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-center gap-2 text-xs font-semibold text-[#0B2545]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B16]" />
            <span>Syncing live Rishikesh adventures, rooms &amp; rentals...</span>
          </div>
        </div>
      )}

      <main className="flex-1">
        {route === 'home' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25 }}
          >
            {/* 1. 24/7 LOOPING VIDEO BACKGROUND OR ADAPTIVE HERO BANNER */}
            <HeroBannerShowcase
              banners={banners}
              heroVideos={heroVideos}
              settings={settings}
              services={services}
              onExploreActivities={() => navigate('activities')}
              onQuickBook={() => openBooking()}
              onNavigateDestination={handleBannerDestination}
            />

            {/* 2. WELCOME TO RIDDHI SIDDHI YATRA CLUB + QUICK APP SHORTCUTS */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-8">
              <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-7 space-y-3">
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                      Welcome to {settings.businessName}
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0B2545] tracking-tight leading-tight">
                      Your Trusted Rishikesh Adventure, Yatra &amp; Travel Companion
                    </h2>
                    <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                      {settings.aboutText ||
                        'Located near Laxman Jhula, Riddhi Siddhi Yatra Club brings together Ganga River Rafting, Bungee Jumping, Riverside Camping, Scooty Rentals, Chardham Yatra, and assisted ticket booking under one transparent roof.'}
                    </p>
                    <div className="pt-1 flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#EFF6FF] border border-blue-200 text-xs font-bold text-[#0B2545]">
                        <UserCheck className="w-4 h-4 text-[#D99B16]" />
                        Owner: {ownerName}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate('about')}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B2545] hover:text-[#D99B16] transition cursor-pointer"
                      >
                        Read Our Story <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* App-Like Quick Category Tiles */}
                  <div className="lg:col-span-5 grid grid-cols-2 gap-3">
                    {[
                      {
                        label: 'Room Booking',
                        sub: `${rooms.filter((r) => r.active).length} Rishikesh stays`,
                        route: 'rooms' as ActiveRoute,
                        icon: BedDouble,
                      },
                      {
                        label: 'Bike & Scooty',
                        sub:
                          rentalVehicles.filter((v) => v.active).length > 0
                            ? `${rentalVehicles.filter((v) => v.active).length} self-drive rides`
                            : 'Live fleet & inquiry',
                        route: 'bike-rental' as ActiveRoute,
                        icon: Bike,
                      },
                      {
                        label: 'Explore All',
                        sub: '10 trips & tickets',
                        route: 'explore' as ActiveRoute,
                        icon: Compass,
                      },
                      {
                        label: 'My Booking',
                        sub: 'Live status & PDFs',
                        route: 'track' as ActiveRoute,
                        icon: Search,
                      },
                    ].map((tile) => {
                      const Icon = tile.icon;
                      return (
                        <button
                          key={tile.label}
                          type="button"
                          onClick={() => navigate(tile.route)}
                          className="text-left p-4 rounded-2xl bg-[#F4F8FC] hover:bg-[#0B2545] hover:text-white border border-blue-100 hover:border-[#0B2545] transition-all group cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-xl bg-[#0B2545] group-hover:bg-[#F5B700] text-[#F5B700] group-hover:text-[#0B2545] flex items-center justify-center mb-2.5 transition-colors">
                            <Icon className="w-4 h-4" />
                          </div>
                          <p className="font-display font-bold text-sm">{tile.label}</p>
                          <p className="text-[11px] text-slate-500 group-hover:text-slate-300 mt-0.5">
                            {tile.sub}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Dedicated Standalone Bike & Scooty Rental Division Callout */}
              <div className="mt-5 rounded-3xl bg-gradient-to-r from-[#0B2545] via-[#134074] to-[#0B2545] text-white p-5 sm:p-7 border border-[#F5B700]/30 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center shrink-0">
                    <Bike className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                      Dedicated Self-Drive Division
                    </p>
                    <h3 className="font-display text-lg sm:text-xl font-bold text-white">
                      Explore Rishikesh On Your Own Ride — Bike &amp; Scooty Rental
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-200 mt-0.5">
                      Activa 6G, NTorq, Royal Enfield Classic 350 &amp; Himalayan • Instant rental + deposit calculator, Hindi WhatsApp booking &amp; Rental Agreement PDF.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('bike-rental')}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] text-sm font-extrabold hover:bg-[#ffca2c] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Bike Rental
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </section>

            {/* 2B. DEDICATED HOME PAGE ROOM BOOKING SECTION */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16] inline-flex items-center gap-1.5">
                    <BedDouble className="w-4 h-4" />
                    Comfortable Stays Near Laxman Jhula
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
                    Room Booking in Rishikesh
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1">
                    Clean AC, Non-AC, Deluxe &amp; Family rooms with real date-wise availability and instant booking.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoomFromHome(null);
                    navigate('rooms');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0B2545] text-white text-xs sm:text-sm font-bold hover:bg-[#134074] cursor-pointer self-start sm:self-auto"
                >
                  Explore All Rooms <ArrowRight className="w-4 h-4 text-[#F5B700]" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {rooms
                  .filter((r) => r.active)
                  .slice(0, 4)
                  .map((room) => {
                    const facilities = getEnabledFacilityLabels(room.facilities);
                    return (
                      <article
                        key={room.id}
                        className="bg-white rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-lg transition-all overflow-hidden flex flex-col"
                      >
                        <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                          <img
                            src={room.images[0] || ASSET_IMAGES.roomsHero}
                            alt={room.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                          <span className="absolute top-3 left-3 px-2.5 py-1 rounded-xl bg-[#0B2545]/90 text-white text-[10px] font-bold">
                            {ROOM_CATEGORY_LABELS[room.category]}
                          </span>
                        </div>
                        <div className="p-4 flex-1 flex flex-col">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-display font-extrabold text-sm sm:text-base text-[#0B2545] leading-snug">
                              {room.name}
                            </h3>
                            <div className="text-right shrink-0">
                              <span className="block font-display font-extrabold text-base text-[#0B2545]">
                                {formatINR(room.pricePerNight)}
                              </span>
                              <span className="text-[10px] text-slate-500">/night</span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1.5 inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-[#D99B16]" />
                            Up to {room.maxGuestsPerRoom} guests • {room.bedDetails}
                          </p>
                          {facilities.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2.5">
                              {facilities.slice(0, 3).map((f) => (
                                <span
                                  key={f.key}
                                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-[#F4F8FC] text-[10px] font-bold text-[#0B2545]"
                                >
                                  <Check className="w-2.5 h-2.5 text-emerald-600" />
                                  {f.shortLabel}
                                </span>
                              ))}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRoomFromHome(room.id);
                              navigate('rooms');
                            }}
                            className="mt-auto pt-4 w-full"
                          >
                            <span className="w-full py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] text-[#0B2545] font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer">
                              View &amp; Book Room
                              <ArrowRight className="w-3.5 h-3.5" />
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
            </section>

            {/* 3. POPULAR ADVENTURES */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                    Thrill &amp; Outdoors
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
                    Popular Adventures
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('activities')}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer self-start sm:self-auto"
                >
                  View All Adventures <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {adventureServices.map((svc) => (
                  <ServiceCard
                    key={svc.id}
                    service={svc}
                    packages={packages}
                    onViewDetails={(s) => setInspectingService(s)}
                    onBookService={(s, pkg) => openBooking(s, pkg)}
                  />
                ))}
              </div>
            </section>

            {/* 3B. PREMIUM BUNGEE JUMPING & ADVENTURE COMBOS SHOWCASE */}
            <BungeeAdventureSection
              activities={bungeeActivities}
              config={bungeeConfig}
              onBookActivity={(activity) => setBookingBungeeActivity(activity)}
              compactHomeMode
              onViewFullPage={() => navigate('activities')}
            />

            {/* 4. EXPLORE RISHIKESH */}
            <section className="bg-[#0B2545] text-white py-14 my-4">
              <div className="max-w-7xl mx-auto px-4 sm:px-6">
                <div className="max-w-2xl mb-8">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                    Destination Guide
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold mt-1">
                    Explore Rishikesh
                  </h2>
                  <p className="mt-2 text-sm sm:text-base text-slate-300">
                    From Grade IV rapids on the sacred Ganga to peaceful Himalayan ghats, discover what makes Rishikesh India’s adventure and spiritual capital.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {RISHIKESH_HIGHLIGHTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="rounded-2xl bg-white/8 border border-white/12 p-5 space-y-2.5 hover:bg-white/12 transition"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center">
                          <Icon className="w-5 h-5" />
                        </div>
                        <h3 className="font-display font-bold text-lg text-white">{item.title}</h3>
                        <p className="text-xs font-semibold text-[#F5B700]">{item.subtitle}</p>
                        <p className="text-xs text-slate-300 leading-relaxed">{item.description}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 5. SPIRITUAL JOURNEYS */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                    Devotion &amp; Heritage
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
                    Spiritual Journeys
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('chardham')}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer self-start sm:self-auto"
                >
                  View Spiritual Tours <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {spiritualServices.map((svc) => (
                  <ServiceCard
                    key={svc.id}
                    service={svc}
                    packages={packages}
                    onViewDetails={(s) => setInspectingService(s)}
                    onBookService={(s, pkg) => openBooking(s, pkg)}
                  />
                ))}
              </div>
            </section>

            {/* 6. TRAVEL & TICKET SERVICES */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                    Seamless Mobility
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
                    Travel &amp; Ticket Services
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('travel')}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer self-start sm:self-auto"
                >
                  All Travel Services <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {transportServices.map((svc) => (
                  <ServiceCard
                    key={svc.id}
                    service={svc}
                    packages={packages}
                    onViewDetails={(s) => setInspectingService(s)}
                    onBookService={(s, pkg) => openBooking(s, pkg)}
                  />
                ))}
              </div>
            </section>

            {/* 7. POPULAR PACKAGES */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
              <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                      Curated Combos &amp; Tariffs
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
                      Popular Packages
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => openBooking()}
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer self-start sm:self-auto"
                  >
                    Request Custom Package <ArrowRight className="w-3.5 h-3.5 text-[#F5B700]" />
                  </button>
                </div>

                {activePackages.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {activePackages.slice(0, 6).map((pkg) => {
                      const parent = services.find((s) => s.id === pkg.serviceId);
                      return (
                        <div
                          key={pkg.id}
                          className="rounded-2xl border border-slate-200 bg-[#F8FAFD] p-5 flex flex-col justify-between gap-4 hover:border-[#0B2545]/30 transition"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-[#D99B16]">
                                {parent?.name || 'Rishikesh Package'}
                              </span>
                              {pkg.price > 0 && (
                                <span className="font-mono-tabular text-lg font-extrabold text-[#0B2545]">
                                  {formatINR(pkg.price)}
                                </span>
                              )}
                            </div>
                            <h3 className="font-display font-bold text-lg text-[#0B2545] mt-1">
                              {pkg.name}
                            </h3>
                            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed line-clamp-3">
                              {pkg.description}
                            </p>
                            {pkg.duration && (
                              <p className="text-xs font-semibold text-slate-500 mt-2">
                                Duration: {pkg.duration}
                                {pkg.price > 0 ? ` • ${pricingUnitLabel(pkg.pricingUnit)}` : ''}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => openBooking(parent, pkg)}
                            className="w-full min-h-[42px] rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-bold hover:bg-[#ffca2c] cursor-pointer transition"
                          >
                            Book This Package
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <PackageCheck className="w-6 h-6 text-[#D99B16] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="font-display font-bold text-base text-[#0B2545]">
                          Custom Rafting + Camping &amp; Chardham Packages Available
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                          Select any service to book immediately, or chat on WhatsApp for tailored family, college, or corporate Rishikesh group packages.
                        </p>
                      </div>
                    </div>
                    <a
                      href={buildWhatsAppLink(
                        settings.whatsappNumber,
                        'Hello Riddhi Siddhi Yatra Club, please share your latest Rishikesh combo packages.'
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebe5d] shrink-0"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Ask for Packages
                    </a>
                  </div>
                )}
              </div>
            </section>

            {/* 8. SPECIAL OFFERS */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
              <div className="rounded-3xl bg-gradient-to-r from-[#0B2545] via-[#134074] to-[#0B2545] text-white p-6 sm:p-8 shadow-md border border-[#F5B700]/30">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                  <div className="space-y-1.5 max-w-md">
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                      <Tag className="w-4 h-4" />
                      Special Offers
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold">
                      Seasonal Deals &amp; Group Savings
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                      Apply official Riddhi Siddhi Yatra Club promo codes at Step 3 of booking, or reach out for custom group rates.
                    </p>
                  </div>

                  {activeOffers.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 flex-1">
                      {activeOffers.slice(0, 3).map((offer) => (
                        <div
                          key={offer.id}
                          className="rounded-2xl bg-white text-[#0B2545] p-4 flex flex-col justify-between gap-2 shadow-sm"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tabular text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#0B2545] border border-blue-200">
                                {offer.code}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(offer.code);
                                  notify(`Promo code ${offer.code} copied!`, 'success');
                                }}
                                className="text-[11px] font-bold text-[#D99B16] hover:underline cursor-pointer"
                              >
                                Copy
                              </button>
                            </div>
                            <h3 className="font-display font-bold text-sm mt-2">{offer.title}</h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Save{' '}
                              <strong className="text-[#0B2545]">
                                {offer.discountType === 'percentage'
                                  ? `${offer.discountValue}%`
                                  : formatINR(offer.discountValue)}
                              </strong>
                              {offer.minBookingAmount > 0
                                ? ` on orders above ${formatINR(offer.minBookingAmount)}`
                                : ''}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openBooking()}
                        className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] font-bold text-sm hover:bg-[#ffca2c] cursor-pointer"
                      >
                        Book Group Experience
                      </button>
                      <a
                        href={buildWhatsAppLink(
                          settings.whatsappNumber,
                          'Hello Riddhi Siddhi Yatra Club, I want to ask about group discounts in Rishikesh.'
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-sm border border-white/20"
                      >
                        <MessageCircle className="w-4 h-4 text-[#25D366]" />
                        Inquire Group Offer
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* 9. WHY CHOOSE US? */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
              <div className="text-center max-w-2xl mx-auto mb-8">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                  The Riddhi Siddhi Promise
                </p>
                <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0B2545] mt-1">
                  Why Choose Us?
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {[
                  {
                    icon: Award,
                    title: 'Owner-Led Rishikesh Desk',
                    desc: `Personally overseen by ${ownerName} near Laxman Jhula — real local coordinators, never anonymous call centres.`,
                  },
                  {
                    icon: CheckCircle2,
                    title: 'Fast Zero-Login Booking',
                    desc: 'Book any experience in minutes with guided steps, automatic pricing, and instant Booking ID generation.',
                  },
                  {
                    icon: ShieldCheck,
                    title: 'Honest Manual Payment Check',
                    desc: 'Pay seamlessly via dynamic UPI QR, tap "I HAVE PAID", and receive manual bank verification plus branded PDFs.',
                  },
                  {
                    icon: HeartHandshake,
                    title: 'Private Document Protection',
                    desc: 'ID proofs and licences are requested only when legally needed and stored privately for admin eyes only.',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 shadow-xs"
                    >
                      <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] text-[#0B2545] flex items-center justify-center">
                        <Icon className="w-5 h-5 text-[#D99B16]" />
                      </div>
                      <h3 className="font-display font-bold text-base text-[#0B2545]">
                        {item.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 10. CUSTOMER EXPERIENCES */}
            <section className="bg-white border-y border-slate-200 py-12">
              <div className="max-w-7xl mx-auto px-4 sm:px-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                      Traveller Highlights
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
                      Customer Experiences
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Authentic memories shared with consent from guests exploring Rishikesh and the Himalayas with our club.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('gallery')}
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer self-start sm:self-auto"
                  >
                    See All Stories <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {customerExperiencePhotos.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-slate-200 bg-[#F8FAFD] overflow-hidden shadow-xs"
                    >
                      <div className="aspect-[16/10] w-full bg-slate-100 overflow-hidden">
                        <SafeImage
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#D99B16]">
                          Verified Rishikesh Moment
                        </p>
                        <h3 className="font-display font-bold text-base text-[#0B2545] mt-0.5">
                          {item.title}
                        </h3>
                        {item.caption && (
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                            {item.caption}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 11. PHOTO GALLERY */}
            <GallerySection photos={gallery} compact />

            {/* 12. CONTACT & LOCATION + TRACK BOOKING */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-14">
              <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-7 space-y-4">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
                    Contact &amp; Location
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
                    Visit or Message Our Rishikesh Desk
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Managed by <strong className="text-[#0B2545]">{ownerName}</strong>. Stop by our Laxman Jhula office or connect directly on WhatsApp and Phone for live guidance.
                  </p>

                  <div className="space-y-2.5 text-sm text-slate-700 pt-1">
                    <p className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-[#D99B16] shrink-0 mt-1" />
                      <span>{settings.address}</span>
                    </p>
                    <p className="flex items-center gap-2.5">
                      <Mail className="w-4 h-4 text-[#D99B16] shrink-0" />
                      <a href={`mailto:${settings.email}`} className="hover:underline font-medium">
                        {settings.email}
                      </a>
                    </p>
                  </div>

                  <div className="pt-2 flex flex-wrap gap-3">
                    <a
                      href={buildWhatsAppLink(settings.whatsappNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white text-sm font-bold hover:bg-[#1ebe5d]"
                    >
                      <MessageCircle className="w-4 h-4" />
                      WhatsApp: {settings.whatsappNumber}
                    </a>
                    <a
                      href={buildTelLink(settings.callNumber)}
                      className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0B2545] text-white text-sm font-bold hover:bg-[#134074]"
                    >
                      <Phone className="w-4 h-4 text-[#F5B700]" />
                      Call: {settings.callNumber}
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-2xl bg-[#0B2545] text-white p-6 space-y-4">
                  <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F5B700]">
                    <Search className="w-4 h-4" />
                    <span>Already Booked?</span>
                  </div>
                  <h3 className="font-display text-2xl font-bold">
                    Check Your Booking &amp; Download PDFs
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    Track real-time admin payment verification and download all 5 official PDF templates anytime with your Booking ID and mobile number.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('track')}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] text-sm font-bold hover:bg-[#ffca2c] cursor-pointer"
                  >
                    Open My Booking Tracker
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </section>
          </motion.div>
        )}

        {route === 'explore' && (
          <ExplorePage
            services={services}
            packages={packages}
            onBookService={(svc) => openBooking(svc, null)}
            onOpenBikeRental={() => navigate('bike-rental')}
            onOpenRooms={() => {
              setSelectedRoomFromHome(null);
              navigate('rooms');
            }}
          />
        )}

        {route === 'rooms' && (
          <RoomBookingPage
            rooms={rooms}
            allocations={roomAllocations}
            offers={offers}
            settings={settings}
            initialSelectedRoomId={selectedRoomFromHome}
            onRefreshRooms={refreshRoomData}
            onGoToTrack={(id) => {
              if (id) {
                setTrackPrefill({ bookingId: id, mobile: '' });
              }
              navigate('track');
            }}
          />
        )}

        {route === 'bike-rental' && (
          <BikeRentalPage
            vehicles={rentalVehicles}
            dateLocks={rentalDateLocks}
            offers={offers}
            settings={settings}
            loading={loadingRentals}
            loadError={bikeRentalLoadError}
            onRefreshRentals={refreshRentalData}
          />
        )}

        {route === 'activities' && (
          <div>
            <BungeeAdventureSection
              activities={bungeeActivities}
              config={bungeeConfig}
              onBookActivity={(activity) => setBookingBungeeActivity(activity)}
            />
            <ServiceCatalog
              services={services}
              packages={packages}
              initialCategory="adventure"
              title="More Rishikesh Adventure Activities"
              subtitle="River Rafting on the Ganga, Riverside Camping, and Local Adventure Experiences in Laxman Jhula."
              onBookService={(svc, pkg) => openBooking(svc, pkg)}
            />
          </div>
        )}

        {route === 'chardham' && (
          <ServiceCatalog
            services={services}
            packages={packages}
            initialCategory="spiritual"
            title="Chardham Yatra & Spiritual Journeys"
            subtitle="Complete Yamunotri, Gangotri, Kedarnath & Badrinath pilgrimage packages, evening Ganga Aarti, and sacred spiritual tours."
            onBookService={(svc, pkg) => openBooking(svc, pkg)}
          />
        )}

        {route === 'travel' && (
          <ServiceCatalog
            services={services}
            packages={packages}
            initialCategory="transport"
            title="Travel, Tickets & Local Mobility"
            subtitle="Assisted train, flight, and bus ticket booking requests (subject to live carrier availability), verified local guides, and local travel services."
            onBookService={(svc, pkg) => openBooking(svc, pkg)}
          />
        )}

        {route === 'gallery' && <GallerySection photos={gallery} />}

        {route === 'track' && (
          <TrackBookingPage
            settings={settings}
            services={services}
            rentalVehicles={rentalVehicles}
            rooms={rooms}
            prefillBookingId={trackPrefill.bookingId}
            prefillMobile={trackPrefill.mobile}
          />
        )}

        {(route === 'about' ||
          route === 'contact' ||
          route === 'privacy' ||
          route === 'terms' ||
          route === 'refund') && <ContactAndAboutPage settings={settings} mode={route} />}
      </main>

      {/* 13. PROFESSIONAL FOOTER + MOBILE BOTTOM NAV + FLOATING WHATSAPP/CALL */}
      <SiteFooter settings={settings} onNavigate={navigate} />
      <FloatingContactActions settings={settings} />
      <MobileBottomNav activeRoute={route} onNavigate={navigate} />

      {/* Service Detail Inspector Modal (from Homepage sections or Banner CTA) */}
      {inspectingService && (
        <ServiceDetailModal
          service={inspectingService}
          packages={packages}
          onClose={() => setInspectingService(null)}
          onBookService={(svc, pkg) => openBooking(svc, pkg)}
        />
      )}

      {/* Fast Mobile-App-Like Booking Modal */}
      {bookingContext && (
        <BookingModal
          services={services}
          packages={packages}
          offers={offers}
          settings={settings}
          initialService={bookingContext.service}
          initialPackage={bookingContext.pkg}
          onClose={() => setBookingContext(null)}
          onTrackBooking={handleTrackRedirect}
          onGoToBikeRental={() => navigate('bike-rental')}
        />
      )}

      {/* Dedicated Bungee Jumping & Adventure Combos Booking Modal */}
      {bookingBungeeActivity && (
        <BungeeBookingModal
          initialActivity={bookingBungeeActivity}
          allActivities={bungeeActivities}
          config={bungeeConfig}
          offers={offers}
          settings={settings}
          onClose={() => setBookingBungeeActivity(null)}
          onTrackBooking={(bookingId, mobile) => {
            setBookingBungeeActivity(null);
            handleTrackRedirect(bookingId, mobile);
          }}
        />
      )}
    </div>
  );
}
