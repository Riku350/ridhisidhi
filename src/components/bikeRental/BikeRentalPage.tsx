import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bike,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  Fuel,
  HardHat,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  Offer,
  RentalBookingLookupRecord,
  RentalDateLock,
  RentalVehicle,
  VehicleCategory,
  WebsiteSettings,
} from '../../types/models';
import { ASSET_IMAGES, DEFAULT_DEPOSIT_REFUND_POLICY, DEFAULT_RENTAL_TERMS } from '../../lib/defaults';
import {
  enumerateRentalDateRange,
  formatDateReadable,
  formatTime12Hour,
  lookupBikeRentalBooking,
  RENTAL_STATUS_STEPS,
  VEHICLE_CATEGORY_LABELS,
} from '../../lib/bikeRentalService';
import { generateBikeRentalPdf } from '../../lib/bikeRentalPdf';
import { buildTelLink, buildWhatsAppLink, formatINR, todayIsoDate } from '../../lib/utils';
import { SafeImage } from '../SafeImage';
import { BikeRentalBookingPage } from './BikeRentalBookingPage';
import { WhatsAppAppSelectorModal } from './WhatsAppAppSelectorModal';

interface BikeRentalPageProps {
  vehicles: RentalVehicle[];
  dateLocks: RentalDateLock[];
  offers: Offer[];
  settings: WebsiteSettings;
  loading?: boolean;
  loadError?: string;
  onRefreshRentals: () => Promise<void>;
}

const CATEGORY_TABS: { id: 'all' | VehicleCategory; label: string }[] = [
  { id: 'all', label: 'All Vehicles' },
  { id: 'scooty', label: 'Scooty' },
  { id: 'scooter', label: 'Scooter' },
  { id: 'motorcycle', label: 'Motorcycle' },
  { id: 'premium_bike', label: 'Premium Bike' },
  { id: 'other', label: 'Other Vehicles' },
];

export function BikeRentalPage({
  vehicles,
  dateLocks,
  offers,
  settings,
  loading = false,
  loadError = '',
  onRefreshRentals,
}: BikeRentalPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | VehicleCategory>('all');
  const [refreshingFleet, setRefreshingFleet] = useState(false);
  const today = todayIsoDate();
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterReturnDate, setFilterReturnDate] = useState('');

  const [bookingVehicle, setBookingVehicle] = useState<RentalVehicle | null>(null);
  const [inspectingVehicle, setInspectingVehicle] = useState<RentalVehicle | null>(null);
  const [inspectPhotoIdx, setInspectPhotoIdx] = useState(0);

  // WhatsApp Inquiry Two-App Selector
  const [waInquiryMessage, setWaInquiryMessage] = useState<string | null>(null);

  // Bike Rental Booking Tracker Modal
  const [showTracker, setShowTracker] = useState(false);
  const [trackId, setTrackId] = useState('');
  const [trackMobile, setTrackMobile] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackedRental, setTrackedRental] = useState<RentalBookingLookupRecord | null>(null);

  const activeVehicles = useMemo(
    () => vehicles.filter((v) => v.active),
    [vehicles]
  );

  const filteredVehicles = useMemo(() => {
    return activeVehicles.filter((v) => {
      if (selectedCategory !== 'all' && v.category !== selectedCategory) return false;
      return true;
    });
  }, [activeVehicles, selectedCategory]);

  const checkDateConflictCount = (vehicleId: string): number => {
    if (!filterStartDate || !filterReturnDate || filterReturnDate < filterStartDate) return 0;
    const span = enumerateRentalDateRange(filterStartDate, filterReturnDate);
    const locked = new Set(dateLocks.filter((l) => l.vehicleId === vehicleId).map((l) => l.date));
    return span.filter((d) => locked.has(d)).length;
  };

  const handleTrackSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError('');
    setTrackedRental(null);
    setTracking(true);
    try {
      const result = await lookupBikeRentalBooking(trackId.trim().toUpperCase(), trackMobile.trim());
      if (!result) {
        setTrackError('No bike rental booking found matching that Booking ID and Mobile Number.');
      } else {
        setTrackedRental(result);
      }
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Unable to check booking right now.');
    } finally {
      setTracking(false);
    }
  };

  // Dedicated full-page booking view when a vehicle is selected
  if (bookingVehicle) {
    return (
      <BikeRentalBookingPage
        vehicles={activeVehicles}
        initialVehicle={bookingVehicle}
        dateLocks={dateLocks}
        offers={offers}
        settings={settings}
        initialStartDate={filterStartDate || undefined}
        initialReturnDate={filterReturnDate || undefined}
        onBack={() => {
          setBookingVehicle(null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onBookingCreated={onRefreshRentals}
      />
    );
  }

  return (
    <div className="bg-[#F4F8FC] pb-16">
      {/* 1. DEDICATED BIKE & SCOOTY RENTAL HERO BANNER */}
      <section className="relative bg-[#071B33] text-white overflow-hidden">
        <div className="relative max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-6 px-5 sm:px-8 lg:px-10 py-10 sm:py-14 flex flex-col justify-center space-y-5 z-10">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#F5B700]">
                Riddhi Siddhi Yatra Club · Dedicated Two-Wheeler Rental
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-[1.1] tracking-tight text-balance">
                EXPLORE RISHIKESH ON YOUR OWN RIDE
              </h1>
              <p className="text-sm sm:text-base text-slate-200 max-w-xl leading-relaxed">
                Book Your Favourite Bike or Scooty and Explore Rishikesh Freely.
              </p>

              {/* Quick Date Availability Filter */}
              <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-3 backdrop-blur-xs">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
                  Check Live Vehicle Availability by Dates
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Pickup Date</label>
                    <input
                      type="date"
                      min={today}
                      value={filterStartDate}
                      onChange={(e) => {
                        setFilterStartDate(e.target.value);
                        if (!filterReturnDate || filterReturnDate < e.target.value) {
                          setFilterReturnDate(e.target.value);
                        }
                      }}
                      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white text-[#0B2545] text-xs font-mono-tabular font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Return Date</label>
                    <input
                      type="date"
                      min={filterStartDate || today}
                      value={filterReturnDate}
                      onChange={(e) => setFilterReturnDate(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white text-[#0B2545] text-xs font-mono-tabular font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="#fleet-catalog"
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] text-[#0B2545] font-display font-bold text-sm transition"
                >
                  <Bike className="w-4 h-4" />
                  Browse Fleet
                </a>
                <button
                  type="button"
                  onClick={() =>
                    setWaInquiryMessage(
                      'नमस्ते RIDDHI SIDDHI YATRA CLUB 🙏\n\nमुझे ऋषिकेश में बाइक / स्कूटी किराये पर लेने की जानकारी चाहिए।\nकृपया उपलब्ध वाहन और किराये की जानकारी साझा कीजिए।\n\nधन्यवाद!'
                    )
                  }
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white font-display font-bold text-sm cursor-pointer transition"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp Booking
                </button>
                <button
                  type="button"
                  onClick={() => setShowTracker(true)}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs sm:text-sm cursor-pointer transition"
                >
                  <Search className="w-4 h-4 text-[#F5B700]" />
                  Track Bike Booking
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 relative min-h-[260px] lg:min-h-[460px]">
              <SafeImage
                src={ASSET_IMAGES.bikeHero}
                alt="Motorcycles and scooters overlooking the Ganga in Rishikesh"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#071B33] via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#071B33] lg:via-[#071B33]/20 lg:to-transparent" />
            </div>
          </div>
        </div>
      </section>

      {/* 2. CATEGORY FILTER BAR & AVAILABLE VEHICLES FLEET */}
      <section id="fleet-catalog" className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
              Rishikesh Self-Ride Fleet
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] mt-1">
              Available Bikes &amp; Scooties
            </h2>
          </div>

          {/* Interactive Category Filter Buttons */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORY_TABS.map((tab) => {
              const active = selectedCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                    active
                      ? 'bg-[#0B2545] text-[#F5B700] shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:border-[#0B2545]/40'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading && activeVehicles.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-[#0B2545] animate-spin mx-auto" />
            <p className="font-display font-bold text-base text-[#0B2545]">
              Checking live bike &amp; scooty availability...
            </p>
          </div>
        ) : loadError && activeVehicles.length === 0 ? (
          <div className="bg-white rounded-3xl border border-amber-200 p-8 sm:p-10 text-center space-y-4 max-w-2xl mx-auto">
            <p className="font-display font-bold text-lg text-[#0B2545]">{loadError}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={refreshingFleet}
                onClick={async () => {
                  setRefreshingFleet(true);
                  try {
                    await onRefreshRentals();
                  } finally {
                    setRefreshingFleet(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${refreshingFleet ? 'animate-spin' : ''}`} />
                Retry Live Availability
              </button>
              <a
                href={buildWhatsAppLink(
                  settings.whatsappNumber,
                  'Hello Riddhi Siddhi Yatra Club, I want information about bike and scooty rental availability in Rishikesh.'
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white text-xs font-extrabold"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp: {settings.whatsappNumber}
              </a>
            </div>
          </div>
        ) : activeVehicles.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center space-y-4 max-w-2xl mx-auto shadow-2xs">
            <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#0B2545] flex items-center justify-center mx-auto">
              <Bike className="w-7 h-7 text-[#D99B16]" />
            </div>
            <p className="font-display font-bold text-xl text-[#0B2545]">
              Currently no vehicles have been added. Please contact us.
            </p>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Our Laxman Jhula desk can assist you directly with available bikes and scooties in Rishikesh. Reach out on WhatsApp or call us anytime.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <a
                href={buildWhatsAppLink(
                  settings.whatsappNumber,
                  'Hello Riddhi Siddhi Yatra Club, I want information about your bike and scooty rental availability in Rishikesh.'
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-sm font-bold transition"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp: {settings.whatsappNumber}
              </a>
              <a
                href={buildTelLink(settings.callNumber)}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-sm font-bold transition"
              >
                <Phone className="w-4 h-4 text-[#F5B700]" />
                Call: {settings.callNumber}
              </a>
            </div>
          </div>
        ) : filteredVehicles.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2">
            <p className="font-display font-bold text-lg text-[#0B2545]">
              No vehicles listed in this category yet
            </p>
            <p className="text-sm text-slate-500">
              Try another category or message our Laxman Jhula desk on WhatsApp for custom two-wheeler availability.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredVehicles.map((vehicle) => {
              const conflictCount = checkDateConflictCount(vehicle.id);
              const isAvailable = vehicle.availabilityStatus === 'available' && conflictCount === 0;

              return (
                <motion.article
                  key={vehicle.id}
                  whileHover={{ y: -3 }}
                  transition={{ duration: 0.18 }}
                  className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xs hover:shadow-md flex flex-col justify-between transition-shadow"
                >
                  <div>
                    {/* Large Crisp 4:3 Vehicle Photo */}
                    <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                      <SafeImage
                        src={vehicle.images?.[0]}
                        alt={`${vehicle.brand} ${vehicle.name}`}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-[#0B2545]/90 text-[#F5B700] text-[11px] font-bold backdrop-blur-xs">
                          {VEHICLE_CATEGORY_LABELS[vehicle.category]}
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold backdrop-blur-xs ${
                            isAvailable
                              ? 'bg-emerald-600/95 text-white'
                              : 'bg-rose-600/95 text-white'
                          }`}
                        >
                          {conflictCount > 0
                            ? 'Booked on Selected Dates'
                            : vehicle.availabilityStatus === 'available'
                              ? 'Available'
                              : vehicle.availabilityStatus === 'maintenance'
                                ? 'In Service'
                                : 'Unavailable'}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 space-y-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-500">
                          {vehicle.brand} · {vehicle.model}
                        </p>
                        <h3 className="font-display text-xl font-bold text-[#0B2545] mt-0.5">
                          {vehicle.name}
                        </h3>
                      </div>

                      <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                        {vehicle.description}
                      </p>

                      {/* Clean Unboxed Key Specs */}
                      <div className="text-xs text-slate-600 space-y-1 pt-1 border-t border-slate-100">
                        <p className="flex items-center gap-2">
                          <HardHat className="w-3.5 h-3.5 text-[#D99B16] shrink-0" />
                          <span className="truncate">{vehicle.helmetAvailability}</span>
                        </p>
                        <p className="flex items-center gap-2">
                          <Fuel className="w-3.5 h-3.5 text-[#0B2545] shrink-0" />
                          <span className="truncate">{vehicle.fuelPolicy}</span>
                        </p>
                        <p className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#D99B16] shrink-0" />
                          <span className="truncate">{vehicle.pickupLocation}</span>
                        </p>
                      </div>

                      {/* Transparent Price + Separate Security Deposit */}
                      <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-semibold text-slate-500">Rental Rate</p>
                          <p className="font-mono-tabular text-lg font-extrabold text-[#0B2545]">
                            {vehicle.perDayPrice > 0 ? `${formatINR(vehicle.perDayPrice)}/day` : 'Contact Desk'}
                          </p>
                          {vehicle.perHourPrice && vehicle.perHourPrice > 0 ? (
                            <p className="text-[11px] font-mono-tabular text-slate-500">
                              or {formatINR(vehicle.perHourPrice)}/hr
                            </p>
                          ) : null}
                        </div>
                        <div className="text-right border-l border-blue-200 pl-3">
                          <p className="text-[11px] font-semibold text-amber-800">Refundable Deposit</p>
                          <p className="font-mono-tabular text-base font-bold text-amber-950">
                            {formatINR(vehicle.securityDeposit)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="px-5 pb-5 pt-1 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectingVehicle(vehicle);
                        setInspectPhotoIdx(0);
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 hover:border-[#0B2545] text-[#0B2545] text-xs font-bold cursor-pointer transition whitespace-nowrap"
                    >
                      View Details
                    </button>
                    <button
                      type="button"
                      disabled={!isAvailable}
                      onClick={() => {
                        setBookingVehicle(vehicle);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-[#0B2545] text-xs font-extrabold cursor-pointer transition"
                    >
                      {conflictCount > 0 ? (
                        'Booked on Dates'
                      ) : vehicle.availabilityStatus !== 'available' ? (
                        vehicle.availabilityStatus === 'maintenance' ? 'In Service' : 'Unavailable'
                      ) : (
                        <>
                          Book Now
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. BOOKING PROCESS (4 SIMPLE STEPS) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-[#0B2545] text-white rounded-3xl p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              Simple Hindi-Friendly Process
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold mt-1">
              How Bike &amp; Scooty Rental Works
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                num: '01',
                title: 'Choose Bike & Dates',
                desc: 'Pick your favourite scooty or motorcycle, select pickup/return timings, and view exact rental + deposit.',
              },
              {
                num: '02',
                title: 'Upload Driving Licence',
                desc: 'Enter rider details and upload Driving Licence front/back privately for fast verification.',
              },
              {
                num: '03',
                title: 'Send on WhatsApp',
                desc: 'Choose WhatsApp or WhatsApp Business to send your auto-prepared Hindi booking message to our desk.',
              },
              {
                num: '04',
                title: 'Admin Check & Handover',
                desc: 'After admin verifies documents & payment, collect your sanitized ride & helmets at Laxman Jhula.',
              },
            ].map((step) => (
              <div
                key={step.num}
                className="rounded-2xl bg-white/8 border border-white/12 p-5 space-y-2"
              >
                <span className="font-mono-tabular text-xs font-extrabold text-[#F5B700]">
                  STEP {step.num}
                </span>
                <h3 className="font-display font-bold text-base text-white">{step.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. RENTAL TERMS & SECURITY DEPOSIT REFUND POLICY */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-3 shadow-2xs">
            <h2 className="font-display text-xl font-bold text-[#0B2545] flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#D99B16]" />
              Rental Terms &amp; Safety Guidelines
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 whitespace-pre-line leading-relaxed">
              {DEFAULT_RENTAL_TERMS}
            </p>
          </div>

          <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 flex flex-col justify-between gap-5 shadow-2xs">
            <div className="space-y-3">
              <h2 className="font-display text-xl font-bold text-[#0B2545] flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700" />
                Security Deposit Refund Policy
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {DEFAULT_DEPOSIT_REFUND_POLICY}
              </p>
            </div>

            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
              <p className="text-xs font-bold text-emerald-950">
                Need help picking the best bike for Neelkanth, Tehri, or Chopta?
              </p>
              <button
                type="button"
                onClick={() =>
                  setWaInquiryMessage(
                    'नमस्ते RIDDHI SIDDHI YATRA CLUB 🙏\n\nमुझे ऋषिकेश में बाइक / स्कूटी रेंटल के बारे में जानकारी चाहिए।\nकृपया उपलब्ध बाइक्स और किराया बताएं।\n\nधन्यवाद!'
                  )
                }
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp se Inquiry Karein
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* VEHICLE DETAILS INSPECTOR MODAL */}
      {inspectingVehicle && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectingVehicle(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-[16/10] bg-slate-100">
              <SafeImage
                src={inspectingVehicle.images?.[inspectPhotoIdx] || inspectingVehicle.images?.[0]}
                alt={inspectingVehicle.name}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={() => setInspectingVehicle(null)}
                aria-label="Close vehicle details"
                className="absolute top-4 right-4 w-10 h-10 rounded-xl bg-[#0B2545]/85 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inspectingVehicle.images && inspectingVehicle.images.length > 1 && (
              <div className="flex gap-2 px-6 pt-4 overflow-x-auto">
                {inspectingVehicle.images.map((img, i) => (
                  <button
                    key={`${img.slice(0, 20)}-${i}`}
                    type="button"
                    onClick={() => setInspectPhotoIdx(i)}
                    className={`w-16 h-12 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                      inspectPhotoIdx === i ? 'border-[#F5B700]' : 'border-transparent'
                    }`}
                  >
                    <SafeImage src={img} alt="Vehicle angle" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#D99B16]">
                    {inspectingVehicle.brand} · {inspectingVehicle.model} ·{' '}
                    {VEHICLE_CATEGORY_LABELS[inspectingVehicle.category]}
                  </p>
                  <h3 className="font-display text-2xl font-bold text-[#0B2545] mt-0.5">
                    {inspectingVehicle.name}
                  </h3>
                </div>
                <div className="text-right">
                  <p className="font-mono-tabular text-xl font-extrabold text-[#0B2545]">
                    {formatINR(inspectingVehicle.perDayPrice)}/day
                  </p>
                  <p className="text-xs font-semibold text-amber-800">
                    Deposit: {formatINR(inspectingVehicle.securityDeposit)}
                  </p>
                </div>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed">
                {inspectingVehicle.description}
              </p>

              {inspectingVehicle.features && inspectingVehicle.features.length > 0 && (
                <div className="text-xs text-slate-700">
                  <span className="font-bold text-[#0B2545]">Features: </span>
                  {inspectingVehicle.features.join(' · ')}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F4F8FC] p-4 rounded-2xl border border-blue-100">
                <p>
                  <strong className="text-[#0B2545]">Fuel Policy:</strong> {inspectingVehicle.fuelPolicy}
                </p>
                <p>
                  <strong className="text-[#0B2545]">Helmets:</strong> {inspectingVehicle.helmetAvailability}
                </p>
                <p>
                  <strong className="text-[#0B2545]">Pickup Desk:</strong> {inspectingVehicle.pickupLocation}
                </p>
                <p>
                  <strong className="text-[#0B2545]">Min Age &amp; Docs:</strong> {inspectingVehicle.minAge}+ yrs ·{' '}
                  {inspectingVehicle.requiresDrivingLicence ? 'Valid DL Mandatory' : 'ID Required'}
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setInspectingVehicle(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={inspectingVehicle.availabilityStatus !== 'available'}
                  onClick={() => {
                    const target = inspectingVehicle;
                    setInspectingVehicle(null);
                    setBookingVehicle(target);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] text-[#0B2545] text-xs font-extrabold cursor-pointer"
                >
                  Proceed to Book {inspectingVehicle.name}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TRACK BIKE RENTAL BOOKING MODAL */}
      {showTracker && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowTracker(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D99B16]">
                  Live Rental Status
                </p>
                <h3 className="font-display text-xl font-bold text-[#0B2545]">
                  Track Bike / Scooty Booking
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTracker(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleTrackSearch(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={trackId}
                onChange={(e) => setTrackId(e.target.value.toUpperCase())}
                placeholder="Booking ID (RSBR-2026-...)"
                className="min-h-[44px] px-3.5 py-2 text-xs font-mono-tabular uppercase border border-slate-300 rounded-xl"
              />
              <input
                type="tel"
                required
                value={trackMobile}
                onChange={(e) => setTrackMobile(e.target.value)}
                placeholder="Registered Mobile Number"
                className="min-h-[44px] px-3.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded-xl"
              />
              <button
                type="submit"
                disabled={tracking}
                className="sm:col-span-2 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-bold hover:bg-[#134074] cursor-pointer"
              >
                {tracking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Check Live Status
              </button>
            </form>

            {trackError && (
              <p className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {trackError}
              </p>
            )}

            {trackedRental && (
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-200 p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono-tabular text-xs font-bold text-[#D99B16]">
                      {trackedRental.bookingId}
                    </p>
                    <h4 className="font-display font-bold text-lg text-[#0B2545]">
                      {trackedRental.vehicleName}
                    </h4>
                    <p className="text-xs text-slate-600">
                      {formatDateReadable(trackedRental.startDate)} ({formatTime12Hour(trackedRental.startTime)}) →{' '}
                      {formatDateReadable(trackedRental.returnDate)} ({formatTime12Hour(trackedRental.returnTime)})
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-lg bg-[#0B2545] text-[#F5B700] text-xs font-bold">
                    {trackedRental.bookingStatus}
                  </span>
                </div>

                {/* 9-Stage Progress Stepper */}
                <div className="space-y-1.5">
                  {RENTAL_STATUS_STEPS.map((step, idx) => {
                    const currentIdx = RENTAL_STATUS_STEPS.indexOf(trackedRental.bookingStatus);
                    const reached = currentIdx >= idx;
                    return (
                      <div key={step} className="flex items-center gap-2 text-xs">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            reached ? 'text-emerald-600' : 'text-slate-300'
                          }`}
                        />
                        <span className={reached ? 'font-bold text-[#0B2545]' : 'text-slate-400'}>
                          {idx + 1}. {step}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="text-xs grid grid-cols-2 gap-2 pt-2 border-t border-blue-200">
                  <p>
                    Payment: <strong>{trackedRental.paymentStatus}</strong>
                  </p>
                  <p>
                    Deposit: <strong>{trackedRental.depositStatus}</strong>
                  </p>
                  <p>
                    Rental: <strong className="font-mono-tabular">{formatINR(trackedRental.rentalCharges)}</strong>
                  </p>
                  <p>
                    Deposit Amt:{' '}
                    <strong className="font-mono-tabular">{formatINR(trackedRental.securityDeposit)}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      generateBikeRentalPdf({
                        kind: 'rental_agreement',
                        booking: trackedRental,
                        settings,
                        mode: 'download',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                    Agreement PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      generateBikeRentalPdf({
                        kind: 'rental_invoice',
                        booking: trackedRental,
                        settings,
                        mode: 'download',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Invoice PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      generateBikeRentalPdf({
                        kind: 'rental_agreement',
                        booking: trackedRental,
                        settings,
                        mode: 'print',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-[#0B2545] text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* WHATSAPP TWO-APP SELECTION MODAL */}
      {waInquiryMessage && (
        <WhatsAppAppSelectorModal
          phoneNumber={settings.whatsappNumber}
          message={waInquiryMessage}
          onClose={() => setWaInquiryMessage(null)}
        />
      )}
    </div>
  );
}
