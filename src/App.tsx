import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Bike,
  CalendarDays,
  Check,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  Users,
} from 'lucide-react';
import {
  ASSET_IMAGES,
  DEFAULT_BANNERS,
  DEFAULT_GALLERY_ITEMS,
  DEFAULT_ROOMS_TEMPLATES,
  DEFAULT_SERVICES_STRUCTURE,
  DEFAULT_SETTINGS,
} from './lib/defaults';
import {
  fetchHomeEssentialData,
  fetchPublicGallery,
  fetchPublicOffers,
  fetchPublicSiteData,
  invalidatePublicCache,
} from './lib/firestoreService';
import { fetchPublicBikeRentalData } from './lib/bikeRentalService';
import { fetchPublicRoomData, ROOM_CATEGORY_LABELS } from './lib/roomService';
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
import { buildTelLink, buildWhatsAppLink, formatINR, todayIsoDate } from './lib/utils';
import {
  type ActiveRoute,
  FloatingContactActions,
  MobileBottomNav,
  SiteFooter,
  SiteHeader,
} from './components/SiteChrome';
import { HeroBannerShowcase } from './components/HeroBannerShowcase';
import { SafeImage } from './components/SafeImage';

// Code-split secondary routes, modals, and Admin Portal
const ServiceCatalog = lazy(() =>
  import('./components/ServiceCatalog').then((m) => ({ default: m.ServiceCatalog }))
);
const ServiceDetailsPage = lazy(() =>
  import('./components/ServiceDetailsPage').then((m) => ({ default: m.ServiceDetailsPage }))
);
import type { ServiceDetailsTarget } from './components/ServiceDetailsPage';
const BungeeAdventureSection = lazy(() =>
  import('./components/BungeeAdventureSection').then((m) => ({
    default: m.BungeeAdventureSection,
  }))
);
const BungeeBookingModal = lazy(() =>
  import('./components/BungeeBookingModal').then((m) => ({ default: m.BungeeBookingModal }))
);
const BookingModal = lazy(() =>
  import('./components/BookingModal').then((m) => ({ default: m.BookingModal }))
);
const ExplorePage = lazy(() =>
  import('./components/ExplorePage').then((m) => ({ default: m.ExplorePage }))
);
const TrackBookingPage = lazy(() =>
  import('./components/TrackBookingPage').then((m) => ({ default: m.TrackBookingPage }))
);
const PhoneLoginPage = lazy(() =>
  import('./components/PhoneLoginPage').then((m) => ({ default: m.PhoneLoginPage }))
);
const GallerySection = lazy(() =>
  import('./components/GalleryAndPages').then((m) => ({ default: m.GallerySection }))
);
const ContactAndAboutPage = lazy(() =>
  import('./components/GalleryAndPages').then((m) => ({ default: m.ContactAndAboutPage }))
);
const BikeRentalPage = lazy(() =>
  import('./components/bikeRental/BikeRentalPage').then((m) => ({ default: m.BikeRentalPage }))
);
const RoomBookingPage = lazy(() =>
  import('./components/rooms/RoomBookingPage').then((m) => ({ default: m.RoomBookingPage }))
);
const AdminPortal = lazy(() =>
  import('./components/admin/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);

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
  'login',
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

function RouteFallback() {
  return (
    <div className="min-h-[45vh] flex items-center justify-center p-8">
      <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B2545]">
        <Loader2 className="w-4 h-4 animate-spin text-[#D99B16]" />
        <span>Loading...</span>
      </div>
    </div>
  );
}

interface HomeServiceCardDef {
  id: string;
  title: string;
  hindi: string;
  image: string;
  serviceId?: string;
  action: 'service' | 'bungee' | 'bike' | 'rooms' | 'travel';
}

const POPULAR_HOME_CARDS: HomeServiceCardDef[] = [
  {
    id: 'rafting',
    title: 'Rafting',
    hindi: 'रिवर राफ्टिंग',
    image: ASSET_IMAGES.rafting,
    serviceId: 'river-rafting',
    action: 'service',
  },
  {
    id: 'bungee',
    title: 'Bungee Jumping',
    hindi: 'बंजी जंपिंग',
    image: ASSET_IMAGES.bungee,
    serviceId: 'bungee-jumping',
    action: 'bungee',
  },
  {
    id: 'camping',
    title: 'Camping',
    hindi: 'रिवरसाइड कैंपिंग',
    image: ASSET_IMAGES.camping,
    serviceId: 'camping',
    action: 'service',
  },
  {
    id: 'chardham',
    title: 'Chardham',
    hindi: 'चारधाम यात्रा',
    image: ASSET_IMAGES.chardham,
    serviceId: 'chardham-yatra',
    action: 'service',
  },
  {
    id: 'bike-rental',
    title: 'Bike Rental',
    hindi: 'बाइक और स्कूटी',
    image: ASSET_IMAGES.bikeHero,
    action: 'bike',
  },
  {
    id: 'room-booking',
    title: 'Room Booking',
    hindi: 'होटल और रूम',
    image: ASSET_IMAGES.roomsHero,
    action: 'rooms',
  },
  {
    id: 'travel-tickets',
    title: 'Travel Tickets',
    hindi: 'ट्रेन, फ्लाइट, बस',
    image: ASSET_IMAGES.hero,
    serviceId: 'train-ticket',
    action: 'travel',
  },
  {
    id: 'local-guide',
    title: 'Local Guide',
    hindi: 'लोकल गाइड',
    image: ASSET_IMAGES.gangaAarti,
    serviceId: 'local-guide',
    action: 'service',
  },
];

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>(parseInitialRoute);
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
  const [loadingRentals, setLoadingRentals] = useState(false);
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

  const [serviceDetailsTarget, setServiceDetailsTarget] = useState<ServiceDetailsTarget | null>(
    null
  );
  const [bookingContext, setBookingContext] = useState<{
    service: ServiceItem;
    pkg: ServicePackage | null;
    initialDate?: string;
    initialPersons?: number;
  } | null>(null);

  const [trackPrefill, setTrackPrefill] = useState<{ bookingId: string; mobile: string }>({
    bookingId: '',
    mobile: '',
  });

  // Homepage Quick Booking bar state
  const minDate = todayIsoDate();
  const [quickServiceKey, setQuickServiceKey] = useState<string>('river-rafting');
  const [quickDate, setQuickDate] = useState<string>(minDate);
  const [quickPersons, setQuickPersons] = useState<number>(2);

  // Lazy load flags to avoid redundant Firestore reads
  const loadedFlagsRef = useRef({
    rentals: false,
    bungee: false,
    offers: false,
    gallery: false,
  });

  const refreshRentalData = useCallback(async () => {
    setLoadingRentals(true);
    try {
      const rentalData = await fetchPublicBikeRentalData();
      setRentalVehicles(rentalData.vehicles);
      setRentalDateLocks(rentalData.dateLocks);
      setBikeRentalLoadError(rentalData.loadError || '');
      loadedFlagsRef.current.rentals = true;
    } catch (err) {
      console.error('Failed to load bike rental data:', err);
      setBikeRentalLoadError(
        'Unable to load live vehicle availability right now. Please tap Retry or contact us.'
      );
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
      loadedFlagsRef.current.bungee = true;
    } catch (err) {
      console.error('Failed to load Bungee Jumping price list:', err);
    }
  }, []);

  const ensureOffersLoaded = useCallback(async () => {
    if (loadedFlagsRef.current.offers) return;
    try {
      const data = await fetchPublicOffers();
      setOffers(data);
      loadedFlagsRef.current.offers = true;
    } catch (err) {
      console.warn('Unable to load offers:', err);
    }
  }, []);

  const ensureGalleryLoaded = useCallback(async () => {
    if (loadedFlagsRef.current.gallery) return;
    try {
      const data = await fetchPublicGallery();
      setGallery(data);
      loadedFlagsRef.current.gallery = true;
    } catch (err) {
      console.warn('Unable to load gallery:', err);
    }
  }, []);

  // Full refresh used by Admin Portal after edits
  const refreshSiteData = useCallback(async () => {
    invalidatePublicCache();
    try {
      const data = await fetchPublicSiteData(true);
      setSettings(data.settings);
      setBanners(data.banners);
      setHeroVideos(data.heroVideos || []);
      setServices(data.services);
      setPackages(data.packages);
      setOffers(data.offers);
      setGallery(data.gallery);
      setHasDbServices(data.hasDbServices);
      loadedFlagsRef.current.offers = true;
      loadedFlagsRef.current.gallery = true;
    } catch (err) {
      console.error('Failed to refresh live site data:', err);
    }
  }, []);

  // Initial mount: load ONLY essential home catalog + rooms in parallel
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [homeData, roomData] = await Promise.all([
          fetchHomeEssentialData(),
          fetchPublicRoomData(),
        ]);
        if (!active) return;
        setSettings(homeData.settings);
        setBanners(homeData.banners);
        setHeroVideos(homeData.heroVideos || []);
        setServices(homeData.services);
        setPackages(homeData.packages);
        setHasDbServices(homeData.hasDbServices);
        setRooms(roomData.rooms);
        setRoomAllocations(roomData.allocations);
      } catch (err) {
        console.error('Failed to load essential site data:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Route-scoped lazy data fetching — zero wasted Firestore reads on homepage
  useEffect(() => {
    if ((route === 'bike-rental' || route === 'track') && !loadedFlagsRef.current.rentals) {
      void refreshRentalData();
    }
    if (route === 'activities' && !loadedFlagsRef.current.bungee) {
      void refreshBungeeData();
    }
    if (route === 'gallery' && !loadedFlagsRef.current.gallery) {
      void ensureGalleryLoaded();
    }
    if (route === 'rooms' || route === 'bike-rental') {
      void ensureOffersLoaded();
    }
    if (route === 'admin') {
      void ensureOffersLoaded();
      void ensureGalleryLoaded();
    }
  }, [route, refreshRentalData, refreshBungeeData, ensureGalleryLoaded, ensureOffersLoaded]);

  useEffect(() => {
    const onHashChange = () => setRoute(parseInitialRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (nextRoute: ActiveRoute) => {
    setServiceDetailsTarget(null);
    setRoute(nextRoute);
    window.location.hash = nextRoute === 'home' ? '' : nextRoute;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBooking = (
    service?: ServiceItem,
    pkg: ServicePackage | null = null,
    opts?: { initialDate?: string; initialPersons?: number }
  ) => {
    const activeList = services.filter((s) => s.active);
    const target = service || activeList[0] || services[0];
    if (!target) return;
    void ensureOffersLoaded();
    setBookingContext({
      service: target,
      pkg,
      initialDate: opts?.initialDate,
      initialPersons: opts?.initialPersons,
    });
  };

  const openServiceDetails = (
    service?: ServiceItem,
    pkg: ServicePackage | null = null,
    opts?: { initialDate?: string; initialPersons?: number }
  ) => {
    const activeList = services.filter((s) => s.active);
    const target = service || activeList[0] || services[0];
    if (!target) return;
    void ensureOffersLoaded();
    setServiceDetailsTarget({
      kind: 'service',
      service: target,
      packages,
      initialPackageId: pkg?.id,
      initialDate: opts?.initialDate,
      initialPersons: opts?.initialPersons,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBungeeDetails = (activity: BungeeActivityItem) => {
    void ensureOffersLoaded();
    void refreshBungeeData();
    setServiceDetailsTarget({
      kind: 'bungee',
      activity,
      config: bungeeConfig,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTrackRedirect = (bookingId: string, mobile: string) => {
    setBookingContext(null);
    setServiceDetailsTarget(null);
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
      openServiceDetails();
      return;
    }
    if (dest.startsWith('service:')) {
      const targetId = dest.replace('service:', '');
      const matched = services.find((s) => s.id === targetId || s.slug === targetId);
      if (matched) {
        openServiceDetails(matched);
        return;
      }
    }
    if ((VALID_ROUTES as string[]).includes(dest)) {
      navigate(dest as ActiveRoute);
    } else {
      navigate('explore');
    }
  };

  const handleQuickBookSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (quickServiceKey === '__rooms__') {
      setSelectedRoomFromHome(null);
      navigate('rooms');
      return;
    }
    if (quickServiceKey === '__bike__') {
      navigate('bike-rental');
      return;
    }
    if (quickServiceKey === 'bungee-jumping') {
      openBungeeDetails(bungeeActivities[0] || DEFAULT_BUNGEE_ACTIVITIES[0]);
      return;
    }
    const matched = services.find((s) => s.id === quickServiceKey || s.slug === quickServiceKey);
    openServiceDetails(matched, null, { initialDate: quickDate, initialPersons: quickPersons });
  };

  const handlePopularCardClick = (card: HomeServiceCardDef) => {
    if (card.action === 'bike') {
      navigate('bike-rental');
      return;
    }
    if (card.action === 'rooms') {
      setSelectedRoomFromHome(null);
      navigate('rooms');
      return;
    }
    if (card.action === 'bungee') {
      navigate('activities');
      return;
    }
    if (card.action === 'travel') {
      navigate('travel');
      return;
    }
    const matched = services.find((s) => s.id === card.serviceId || s.slug === card.serviceId);
    openServiceDetails(matched, null);
  };

  const serviceStartingPrice = useCallback(
    (serviceId?: string): number => {
      if (!serviceId) return 0;
      const svc = services.find((s) => s.id === serviceId || s.slug === serviceId);
      if (!svc) return 0;
      const activePkgs = packages.filter((p) => p.serviceId === svc.id && p.active && p.price > 0);
      if (activePkgs.length > 0) return Math.min(...activePkgs.map((p) => p.price));
      return svc.basePrice || 0;
    },
    [services, packages]
  );

  const activeRooms = useMemo(() => rooms.filter((r) => r.active), [rooms]);

  if (route === 'admin') {
    return (
      <Suspense fallback={<RouteFallback />}>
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
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F8FC] text-[#0B2545] overflow-x-hidden">
      {/* 1. LOGO + MENU */}
      <SiteHeader
        settings={settings}
        activeRoute={route}
        onNavigate={navigate}
        onQuickBook={() => openServiceDetails()}
      />

      <main className="flex-1">
        {serviceDetailsTarget ? (
          <Suspense fallback={<RouteFallback />}>
            <ServiceDetailsPage
              target={serviceDetailsTarget}
              settings={settings}
              onBack={() => {
                setServiceDetailsTarget(null);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onContinue={(chosenPkg) => {
                if (serviceDetailsTarget.kind === 'service') {
                  openBooking(serviceDetailsTarget.service, chosenPkg || null, {
                    initialDate: serviceDetailsTarget.initialDate,
                    initialPersons: serviceDetailsTarget.initialPersons,
                  });
                } else if (serviceDetailsTarget.kind === 'bungee') {
                  void ensureOffersLoaded();
                  setBookingBungeeActivity(serviceDetailsTarget.activity);
                }
              }}
            />
          </Suspense>
        ) : (
          <>
        {route === 'home' && (
          <div className="page-fade">
            {/* 2. ATTRACTIVE HERO BANNER */}
            <HeroBannerShowcase
              banners={banners}
              heroVideos={heroVideos}
              settings={settings}
              services={services}
              onExploreActivities={() => navigate('explore')}
              onQuickBook={() => openServiceDetails()}
              onNavigateDestination={handleBannerDestination}
            />

            {/* 3. QUICK BOOKING */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 -mt-5 relative z-20">
              <form
                onSubmit={handleQuickBookSubmit}
                className="bg-white rounded-2xl border border-slate-200 shadow-md p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
              >
                <div className="lg:col-span-4">
                  <label
                    htmlFor="quick-service"
                    className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                  >
                    Select Service / सेवा चुनें
                  </label>
                  <select
                    id="quick-service"
                    value={quickServiceKey}
                    onChange={(e) => setQuickServiceKey(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                  >
                    <option value="river-rafting">River Rafting (राफ्टिंग)</option>
                    <option value="bungee-jumping">Bungee Jumping (बंजी जंपिंग)</option>
                    <option value="camping">Riverside Camping (कैंपिंग)</option>
                    <option value="chardham-yatra">Chardham Yatra (चारधाम)</option>
                    <option value="__rooms__">Room Booking (रूम बुकिंग)</option>
                    <option value="__bike__">Bike &amp; Scooty Rental (बाइक रेंटल)</option>
                    <option value="train-ticket">Train / Flight / Bus Tickets</option>
                    <option value="local-guide">Local Guide (लोकल गाइड)</option>
                  </select>
                </div>

                <div className="lg:col-span-3">
                  <label
                    htmlFor="quick-date"
                    className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                  >
                    Date / तारीख
                  </label>
                  <input
                    id="quick-date"
                    type="date"
                    min={minDate}
                    value={quickDate}
                    onChange={(e) => setQuickDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label
                    htmlFor="quick-persons"
                    className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                  >
                    Persons / व्यक्ति
                  </label>
                  <input
                    id="quick-persons"
                    type="number"
                    min={1}
                    max={50}
                    value={quickPersons}
                    onChange={(e) => setQuickPersons(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div className="lg:col-span-3">
                  <button
                    type="submit"
                    className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] active:scale-[0.98] text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-transform cursor-pointer"
                  >
                    <CalendarDays className="w-4 h-4" />
                    Quick Book
                  </button>
                </div>
              </form>
            </section>

            {/* 4. POPULAR SERVICES (8 Clean Cards) */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-8">
              <div className="flex items-end justify-between gap-3 mb-5">
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
                    Popular Services
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Book fast • No login required
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('explore')}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer whitespace-nowrap"
                >
                  All Services <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-5">
                {POPULAR_HOME_CARDS.map((card) => {
                  const price =
                    card.action === 'bungee'
                      ? 2500
                      : card.action === 'rooms' && activeRooms.length > 0
                        ? Math.min(...activeRooms.map((r) => r.pricePerNight))
                        : serviceStartingPrice(card.serviceId);

                  return (
                    <article
                      key={card.id}
                      className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col"
                    >
                      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                        <SafeImage
                          src={card.image}
                          alt={card.title}
                          width={400}
                          height={300}
                          className="w-full h-full object-cover"
                        />
                        {price > 0 && (
                          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-lg bg-[#0B2545]/90 text-[#F5B700] text-[11px] font-bold font-mono-tabular">
                            From {formatINR(price)}
                          </span>
                        )}
                      </div>
                      <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm sm:text-base font-bold text-[#0B2545] leading-snug">
                            {card.title}
                          </h3>
                          <p className="text-[11px] text-slate-500 mt-0.5">{card.hindi}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePopularCardClick(card)}
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] active:scale-[0.98] text-[#0B2545] text-xs font-extrabold transition-transform cursor-pointer"
                        >
                          BOOK NOW
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* 5. ROOM BOOKING */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
              <div className="flex items-end justify-between gap-3 mb-5">
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] inline-flex items-center gap-2">
                    <BedDouble className="w-6 h-6 text-[#D99B16]" />
                    <span>Room Booking</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Clean stays near Laxman Jhula, Rishikesh
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoomFromHome(null);
                    navigate('rooms');
                  }}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer whitespace-nowrap"
                >
                  All Rooms <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                {activeRooms.slice(0, 4).map((room) => (
                  <article
                    key={room.id}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col"
                  >
                    <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                      <SafeImage
                        src={room.images[0] || ASSET_IMAGES.roomsHero}
                        alt={room.name}
                        width={400}
                        height={300}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-[#0B2545]/90 text-white text-[10px] font-bold">
                        {ROOM_CATEGORY_LABELS[room.category]}
                      </span>
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display font-bold text-sm sm:text-base text-[#0B2545] leading-snug">
                            {room.name}
                          </h3>
                          <div className="text-right shrink-0">
                            <span className="block font-mono-tabular font-extrabold text-sm sm:text-base text-[#0B2545]">
                              {formatINR(room.pricePerNight)}
                            </span>
                            <span className="text-[10px] text-slate-500">/night</span>
                          </div>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[#D99B16]" />
                          Up to {room.maxGuestsPerRoom} guests • {room.bedDetails}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRoomFromHome(room.id);
                          navigate('rooms');
                        }}
                        className="w-full min-h-[44px] py-2 rounded-xl bg-[#0B2545] hover:bg-[#134074] active:scale-[0.98] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-transform cursor-pointer"
                      >
                        Book Room
                        <ArrowRight className="w-3.5 h-3.5 text-[#F5B700]" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* 6. BIKE RENTAL */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
              <div className="rounded-3xl bg-[#0B2545] text-white overflow-hidden border border-[#F5B700]/30 shadow-sm grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-5 aspect-[16/10] md:aspect-auto bg-slate-900 overflow-hidden">
                  <SafeImage
                    src={ASSET_IMAGES.bikeHero}
                    alt="Bike and Scooty Rental in Rishikesh"
                    width={640}
                    height={400}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center gap-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#F5B700] inline-flex items-center gap-1.5">
                      <Bike className="w-4 h-4" />
                      Bike &amp; Scooty Rental • बाइक रेंटल
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                      Explore Rishikesh On Your Own Ride
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-200 mt-1.5">
                      Activa, NTorq, Royal Enfield &amp; Himalayan • Helmet included • Instant date booking.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs text-slate-200">
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5 text-[#F5B700]" />
                      Per-Day &amp; Per-Hour Rates
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5 text-[#F5B700]" />
                      Laxman Jhula Pickup
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => navigate('bike-rental')}
                      className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] active:scale-[0.98] text-[#0B2545] text-sm font-extrabold transition-transform cursor-pointer"
                    >
                      Book Bike / Scooty
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 7. CONTACT / WHATSAPP */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-12">
              <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-8 space-y-3">
                  <h2 className="font-display text-2xl font-bold text-[#0B2545]">
                    Need Help? Contact Us
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-[#D99B16] shrink-0 mt-0.5" />
                    <span>{settings.address}</span>
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <a
                      href={buildWhatsAppLink(settings.whatsappNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-sm font-bold"
                    >
                      <MessageCircle className="w-4 h-4" />
                      WhatsApp {settings.whatsappNumber}
                    </a>
                    <a
                      href={buildTelLink(settings.callNumber)}
                      className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-sm font-bold"
                    >
                      <Phone className="w-4 h-4 text-[#F5B700]" />
                      Call {settings.callNumber}
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-2xl bg-[#F4F8FC] border border-blue-100 p-5 space-y-3">
                  <p className="font-display font-bold text-base text-[#0B2545] inline-flex items-center gap-2">
                    <Search className="w-4 h-4 text-[#D99B16]" />
                    My Booking / मेरी बुकिंग
                  </p>
                  <p className="text-xs text-slate-600">
                    Check booking status or download your PDF voucher.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('track')}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Track My Booking
                    <ArrowRight className="w-3.5 h-3.5 text-[#F5B700]" />
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        <Suspense fallback={<RouteFallback />}>
          {route === 'explore' && (
            <ExplorePage
              services={services}
              packages={packages}
              onBookService={(svc) => openServiceDetails(svc, null)}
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
                onBookActivity={(activity) => openBungeeDetails(activity)}
              />
              <ServiceCatalog
                services={services}
                packages={packages}
                initialCategory="adventure"
                title="Rishikesh Adventure Activities"
                subtitle="River Rafting, Camping & Adventure in Laxman Jhula."
                onBookService={(svc, pkg) => openServiceDetails(svc, pkg)}
              />
            </div>
          )}

          {route === 'chardham' && (
            <ServiceCatalog
              services={services}
              packages={packages}
              initialCategory="spiritual"
              title="Chardham Yatra & Spiritual Tours"
              subtitle="Yamunotri, Gangotri, Kedarnath, Badrinath & Ganga Aarti."
              onBookService={(svc, pkg) => openServiceDetails(svc, pkg)}
            />
          )}

          {route === 'travel' && (
            <ServiceCatalog
              services={services}
              packages={packages}
              initialCategory="transport"
              title="Travel Tickets & Local Guide"
              subtitle="Train, Flight, Bus tickets & Local Rishikesh guides."
              onBookService={(svc, pkg) => openServiceDetails(svc, pkg)}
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
              onGoToLogin={() => navigate('login')}
              onExploreServices={() => navigate('explore')}
            />
          )}

          {route === 'login' && (
            <PhoneLoginPage
              settings={settings}
              onSuccessGoToMyBookings={() => navigate('track')}
              onGoHome={() => navigate('home')}
            />
          )}

          {(route === 'about' ||
            route === 'contact' ||
            route === 'privacy' ||
            route === 'terms' ||
            route === 'refund') && <ContactAndAboutPage settings={settings} mode={route} />}
        </Suspense>
          </>
        )}
      </main>

      <SiteFooter settings={settings} onNavigate={navigate} />
      <FloatingContactActions settings={settings} />
      <MobileBottomNav activeRoute={route} onNavigate={navigate} />

      {/* Code-split Modals — loaded ONLY when opened */}
      <Suspense fallback={null}>

        {bookingContext && (
          <BookingModal
            services={services}
            packages={packages}
            offers={offers}
            settings={settings}
            initialService={bookingContext.service}
            initialPackage={bookingContext.pkg}
            initialDate={bookingContext.initialDate}
            initialPersons={bookingContext.initialPersons}
            onClose={() => setBookingContext(null)}
            onTrackBooking={handleTrackRedirect}
            onGoToBikeRental={() => navigate('bike-rental')}
          />
        )}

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
      </Suspense>
    </div>
  );
}
