import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Compass,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import {
  DEFAULT_GALLERY_ITEMS,
  DEFAULT_SERVICES_STRUCTURE,
  DEFAULT_SETTINGS,
} from './lib/defaults';
import { fetchPublicSiteData } from './lib/firestoreService';
import type {
  GalleryPhoto,
  Offer,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from './types/models';
import { buildTelLink, buildWhatsAppLink, formatINR } from './lib/utils';
import {
  type ActiveRoute,
  FloatingContactActions,
  SiteFooter,
  SiteHeader,
} from './components/SiteChrome';
import { SafeImage } from './components/SafeImage';
import { ServiceCatalog } from './components/ServiceCatalog';
import { BookingModal } from './components/BookingModal';
import { TrackBookingPage } from './components/TrackBookingPage';
import { ContactAndAboutPage, GallerySection } from './components/GalleryAndPages';
import { AdminPortal } from './components/admin/AdminPortal';

const VALID_ROUTES: ActiveRoute[] = [
  'home',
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

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>(parseInitialRoute);
  const [loadingSite, setLoadingSite] = useState(true);
  const [settings, setSettings] = useState<WebsiteSettings>(DEFAULT_SETTINGS);
  const [services, setServices] = useState<ServiceItem[]>(DEFAULT_SERVICES_STRUCTURE);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [gallery, setGallery] = useState<GalleryPhoto[]>(DEFAULT_GALLERY_ITEMS);
  const [hasDbServices, setHasDbServices] = useState(false);

  // Active Booking Modal state
  const [bookingContext, setBookingContext] = useState<{
    service: ServiceItem;
    pkg: ServicePackage | null;
  } | null>(null);

  // Prefill Track Booking after submission
  const [trackPrefill, setTrackPrefill] = useState<{ bookingId: string; mobile: string }>({
    bookingId: '',
    mobile: '',
  });

  const refreshSiteData = useCallback(async () => {
    try {
      const data = await fetchPublicSiteData();
      setSettings(data.settings);
      setServices(data.services);
      setPackages(data.packages);
      setOffers(data.offers);
      setGallery(data.gallery);
      setHasDbServices(data.hasDbServices);
    } catch (err) {
      console.error('Failed to load live site data from Firestore:', err);
    } finally {
      setLoadingSite(false);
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
    setTrackPrefill({ bookingId, mobile });
    navigate('track');
  };

  if (route === 'admin') {
    return (
      <AdminPortal
        settings={settings}
        services={services}
        packages={packages}
        offers={offers}
        gallery={gallery}
        hasDbServices={hasDbServices}
        onRefreshSite={refreshSiteData}
        onExitAdmin={() => navigate('home')}
      />
    );
  }

  const activeOffers = offers.filter((o) => o.active);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Optional Admin-Controlled Announcement Banner */}
      {settings.bannerText && (
        <div className="bg-[#0B4F6C] text-white text-xs text-center px-4 py-2 font-medium">
          {settings.bannerText}
        </div>
      )}

      <SiteHeader
        settings={settings}
        activeRoute={route}
        onNavigate={navigate}
        onQuickBook={() => openBooking()}
      />

      {loadingSite && (
        <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B4F6C]" />
          Loading latest services and rates...
        </div>
      )}

      <main className="flex-1">
        {route === 'home' && (
          <>
            {/* HERO SECTION */}
            <section className="relative overflow-hidden bg-[#0B1C26]">
              <div className="absolute inset-0">
                <SafeImage
                  src={settings.heroImageUrl}
                  alt="Rishikesh Ganga river and Himalayan foothills"
                  className="w-full h-full object-cover object-center"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#07131B]/90 via-[#07131B]/55 to-[#07131B]/30" />
              </div>

              <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-24 sm:py-32 lg:py-36">
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  className="max-w-3xl space-y-6"
                >
                  <p className="text-xs sm:text-sm font-medium text-amber-300 tracking-wide">
                    Laxman Jhula, Rishikesh · Uttarakhand, India
                  </p>

                  <h1 className="font-display text-3xl sm:text-5xl lg:text-[3.5rem] font-semibold text-white leading-[1.1] tracking-tight">
                    {settings.heroTitle}
                  </h1>

                  <p className="text-base sm:text-lg text-slate-200 leading-relaxed max-w-2xl">
                    {settings.heroSubtitle}
                  </p>

                  <div className="pt-2 flex flex-wrap items-center gap-3.5">
                    <button
                      type="button"
                      onClick={() => openBooking()}
                      className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-[#0B4F6C] rounded-lg hover:bg-[#0E6082] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Book Your Experience
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => navigate('activities')}
                      className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-medium text-white bg-white/12 backdrop-blur-xs border border-white/30 rounded-lg hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Explore Activities
                    </button>

                    <a
                      href={buildWhatsAppLink(settings.whatsappNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937] transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-4 h-4" />
                      WhatsApp Us
                    </a>
                  </div>
                </motion.div>
              </div>
            </section>

            {/* Full-Width 4-Column Trust Strip below Hero */}
            <section className="bg-white border-b border-slate-200">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">Direct Booking, Zero Login</p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Book rafting, camping, Chardham Yatra, or scooties directly without OTP or account sign-up.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">Verified UPI Payments</p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Exact-amount dynamic UPI QR with manual desk verification and official confirmation receipt.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">Laxman Jhula Ground Desk</p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Located at Anand Dham Ashram, Near Paidal Marg — real Rishikesh coordinators on call.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">Private Document Vault</p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Permit IDs and driving licences are requested only when legally required and stored privately.
                  </p>
                </div>
              </div>
            </section>

            {/* Active Admin-Managed Promotional Offers Strip */}
            {activeOffers.length > 0 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
                <div className="bg-white border border-amber-200/80 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                      <Tag className="w-4 h-4" />
                      <span>Active Club Offers</span>
                    </div>
                    <h2 className="font-display text-2xl font-semibold text-slate-900">
                      Seasonal Discounts & Group Codes
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 flex-1 max-w-3xl">
                    {activeOffers.slice(0, 3).map((offer) => (
                      <div key={offer.id} className="p-4 rounded-lg bg-amber-50/60 border border-amber-200/70">
                        <p className="font-mono-tabular text-sm font-bold text-[#0B4F6C]">{offer.code}</p>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{offer.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Save{' '}
                          {offer.discountType === 'percentage'
                            ? `${offer.discountValue}%`
                            : formatINR(offer.discountValue)}
                          {offer.minBookingAmount > 0 ? ` on orders above ${formatINR(offer.minBookingAmount)}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Complete Services Catalog */}
            <ServiceCatalog
              services={services}
              packages={packages}
              onBookService={(svc, pkg) => openBooking(svc, pkg)}
            />

            {/* Editorial 4-Step Booking Process & Track Booking Callout */}
            <section className="bg-white border-y border-slate-200">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                <div className="lg:col-span-7 space-y-6">
                  <div>
                    <h2 className="font-display text-3xl font-semibold text-slate-900 tracking-tight">
                      How Booking & Verification Works
                    </h2>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-xl">
                      Transparent pricing, private document handling, and real human confirmation at every step.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
                    {[
                      {
                        num: '01.',
                        title: 'Choose Activity & Package',
                        body: 'Pick River Rafting, Bungee, Camping, Scooty Rental, Chardham Yatra, or Ticket Assistance with transparent rates.',
                      },
                      {
                        num: '02.',
                        title: 'Add Travellers & Required IDs',
                        body: 'No sign-up needed. Upload ID proofs only when required for river permits, vehicle handover, or yatra registration.',
                      },
                      {
                        num: '03.',
                        title: 'Scan Dynamic UPI QR',
                        body: 'Pay the exact calculated full or advance amount via UPI and share your UTR reference & screenshot.',
                      },
                      {
                        num: '04.',
                        title: 'Track Status & Download PDF',
                        body: 'Receive an instant Booking ID (RSSC-YYYY-XXXXXX). Track verification live and download your confirmation PDF.',
                      },
                    ].map((step) => (
                      <div key={step.num} className="space-y-1.5">
                        <h3 className="font-display text-lg font-semibold text-slate-900">
                          <span className="text-[#0B4F6C] mr-1.5">{step.num}</span>
                          {step.title}
                        </h3>
                        <p className="text-sm text-slate-600 leading-relaxed">{step.body}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right Track & Direct Desk Panel */}
                <div className="lg:col-span-5 bg-[#F8FAFC] border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#0B4F6C]">
                      <Search className="w-4 h-4" />
                      <span>Already Booked?</span>
                    </div>
                    <h3 className="font-display text-2xl font-semibold text-slate-900">
                      Track Your Booking Live
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Check payment verification, booking confirmation, and download your official receipt with your Booking ID and mobile number.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('track')}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] transition-colors cursor-pointer"
                  >
                    Open Booking Tracker
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <div className="pt-5 border-t border-slate-200 space-y-2.5 text-sm text-slate-700">
                    <p className="text-xs font-semibold text-slate-500">Speak With Our Rishikesh Desk</p>
                    <div className="flex flex-wrap gap-2.5">
                      <a
                        href={buildTelLink(settings.callNumber)}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 font-mono-tabular"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#0B4F6C]" />
                        {settings.callNumber}
                      </a>
                      <a
                        href={buildWhatsAppLink(settings.whatsappNumber)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937] font-mono-tabular"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        {settings.whatsappNumber}
                      </a>
                    </div>
                    <p className="text-xs text-slate-500 flex items-start gap-1.5 pt-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>{settings.address}</span>
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Gallery Preview */}
            <GallerySection photos={gallery} compact />
          </>
        )}

        {route === 'activities' && (
          <ServiceCatalog
            services={services}
            packages={packages}
            initialCategory="adventure"
            title="Rishikesh Adventure Activities"
            subtitle="River Rafting on the Ganga, Himalayan Bungee Jumping, Riverside Camping, and Scooty Rentals in Laxman Jhula."
            onBookService={(svc, pkg) => openBooking(svc, pkg)}
          />
        )}

        {route === 'chardham' && (
          <ServiceCatalog
            services={services}
            packages={packages}
            initialCategory="spiritual"
            title="Chardham Yatra & Spiritual Journeys"
            subtitle="Complete Yamunotri, Gangotri, Kedarnath & Badrinath pilgrimage packages, evening Ganga Aarti, and sacred cave tours."
            onBookService={(svc, pkg) => openBooking(svc, pkg)}
          />
        )}

        {route === 'travel' && (
          <ServiceCatalog
            services={services}
            packages={packages}
            initialCategory="transport"
            title="Travel, Tickets & Local Mobility"
            subtitle="Assisted train, flight, and bus ticket booking requests (subject to live carrier availability), verified local guides, and private cabs."
            onBookService={(svc, pkg) => openBooking(svc, pkg)}
          />
        )}

        {route === 'gallery' && <GallerySection photos={gallery} />}

        {route === 'track' && (
          <TrackBookingPage
            settings={settings}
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

      <SiteFooter settings={settings} onNavigate={navigate} />
      <FloatingContactActions settings={settings} />

      {/* Zero-Login Booking Modal */}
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
        />
      )}
    </div>
  );
}
