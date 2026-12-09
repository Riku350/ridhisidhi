import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  FileText,
  Film,
  Fuel,
  HardHat,
  Image as ImageIcon,
  Info,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  BungeeActivityItem,
  BungeeConfig,
  RentalDateLock,
  RentalVehicle,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from '../types/models';
import {
  ASSET_IMAGES,
  DEFAULT_DEPOSIT_REFUND_POLICY,
  DEFAULT_RENTAL_TERMS,
} from '../lib/defaults';
import { VEHICLE_CATEGORY_LABELS } from '../lib/bikeRentalService';
import { formatINR, pricingUnitLabel, todayIsoDate } from '../lib/utils';
import { SafeImage } from './SafeImage';

export type ServiceDetailsTarget =
  | {
      kind: 'service';
      service: ServiceItem;
      packages: ServicePackage[];
      initialPackageId?: string;
      initialDate?: string;
      initialPersons?: number;
    }
  | {
      kind: 'bungee';
      activity: BungeeActivityItem;
      config: BungeeConfig;
    }
  | {
      kind: 'bike';
      vehicle: RentalVehicle;
      dateLocks: RentalDateLock[];
      filterStartDate?: string;
      filterReturnDate?: string;
    };

interface ServiceDetailsPageProps {
  target: ServiceDetailsTarget;
  settings: WebsiteSettings;
  onBack: () => void;
  onContinue: (selectedPackage?: ServicePackage | null) => void;
}

function buildNextDays(count: number): { iso: string; dayShort: string; label: string }[] {
  const start = new Date(`${todayIsoDate()}T00:00:00`);
  const list: { iso: string; dayShort: string; label: string }[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    list.push({
      iso: `${yyyy}-${mm}-${dd}`,
      dayShort: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
    });
  }
  return list;
}

function formatIsoShort(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const ServiceDetailsPage: React.FC<ServiceDetailsPageProps> = ({
  target,
  settings,
  onBack,
  onContinue,
}) => {
  const servicePackages = useMemo(() => {
    if (target.kind !== 'service') return [];
    return target.packages.filter((p) => p.serviceId === target.service.id && p.active);
  }, [target]);

  const [selectedPackageId, setSelectedPackageId] = useState<string>(() => {
    if (target.kind !== 'service') return '';
    if (target.initialPackageId) return target.initialPackageId;
    const first = target.packages.find((p) => p.serviceId === target.service.id && p.active);
    return first?.id || '';
  });

  const selectedPackage =
    servicePackages.find((p) => p.id === selectedPackageId) || servicePackages[0] || null;

  const images = useMemo<string[]>(() => {
    if (target.kind === 'service') {
      return target.service.images?.length ? target.service.images : [ASSET_IMAGES.hero];
    }
    if (target.kind === 'bungee') {
      return [target.activity.imageUrl || target.config.heroImageUrl || ASSET_IMAGES.bungeeHero];
    }
    return target.vehicle.images?.length ? target.vehicle.images : [ASSET_IMAGES.bikeHero];
  }, [target]);

  const videoUrl = target.kind === 'service' ? target.service.videoUrl?.trim() || '' : '';
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [mediaMode, setMediaMode] = useState<'photo' | 'video'>('photo');

  const nextTenDays = useMemo(() => buildNextDays(10), []);

  // Derive normalized view data for all 3 targets
  const viewData = useMemo(() => {
    if (target.kind === 'service') {
      const s = target.service;
      const categoryLabel =
        s.category === 'spiritual'
          ? 'Spiritual & Yatra'
          : s.category === 'transport'
            ? 'Travel & Tickets'
            : 'Rishikesh Adventure';
      const activePrice =
        selectedPackage && selectedPackage.price > 0
          ? selectedPackage.price
          : s.basePrice > 0
            ? s.basePrice
            : 0;
      const activeUnit = selectedPackage
        ? pricingUnitLabel(selectedPackage.pricingUnit)
        : pricingUnitLabel(s.pricingUnit);

      const inclusions =
        selectedPackage?.inclusions && selectedPackage.inclusions.length > 0
          ? selectedPackage.inclusions
          : s.inclusions || [];
      const exclusions =
        selectedPackage?.exclusions && selectedPackage.exclusions.length > 0
          ? selectedPackage.exclusions
          : s.exclusions || [];

      const importantLines: string[] = [];
      if (s.instructions) importantLines.push(s.instructions);
      if (s.safetyRequirements) importantLines.push(s.safetyRequirements);
      if (s.minAge > 1) importantLines.push(`Minimum age: ${s.minAge} years & above.`);
      if (s.timeSlots?.length) importantLines.push(`Time slots: ${s.timeSlots.join(', ')}.`);
      if (s.requiresIdProof) {
        importantLines.push(
          s.idRequirementReason || 'Carry a valid Government Photo ID at reporting time.'
        );
      }

      const conditions =
        s.bookingConditions?.trim() ||
        'Booking request is confirmed after admin verification. Carry valid ID proof and report 15 minutes before the scheduled slot.';

      return {
        categoryLabel,
        title: s.name,
        shortDescription: s.shortDescription,
        fullDescription: s.description && s.description !== s.shortDescription ? s.description : '',
        priceDisplay: activePrice > 0 ? formatINR(activePrice) : 'Instant Quote',
        priceSubtext: activePrice > 0 ? activeUnit : 'Confirmed by Rishikesh Desk',
        duration: selectedPackage?.duration || s.duration || '',
        location: s.location?.trim() || settings.address || 'Laxman Jhula, Rishikesh',
        inclusions,
        exclusions,
        importantLines,
        itinerary: s.itinerary || '',
        conditions,
        isAvailable: s.active,
        unavailableMessage: '',
      };
    }

    if (target.kind === 'bungee') {
      const { activity, config } = target;
      const isCombo = activity.category === 'combo';
      const inclusions = [
        activity.includesText || 'Jump Video & Tapovan Cab Included',
        'Certified Jump Masters & International Safety Harness',
        'Complimentary Tapovan Office to Jump Site Cab Pickup & Drop',
      ];
      const importantLines = [
        config.pickupHeadline ? `${config.pickupHeadline} — ${config.pickupDetails}` : '',
        config.cabDepartureSlots?.length
          ? `Cab Departure Timings: ${config.cabDepartureSlots.join(' · ')}`
          : '',
        'Participants must meet age (12+ yrs) & standard weight eligibility (40 kg – 110 kg).',
        'Wear comfortable clothing and sports shoes. Avoid heavy meals right before the jump.',
      ].filter(Boolean);

      return {
        categoryLabel: isCombo ? 'Special Adventure Combo' : 'Bungee & Extreme Adventure',
        title: activity.name,
        shortDescription: activity.description,
        fullDescription: '',
        priceDisplay: formatINR(activity.price),
        priceSubtext:
          activity.pricingType === 'couple' ? 'per couple (2 persons)' : 'per person',
        duration: 'Half Day (with Tapovan Cab)',
        location: 'Tapovan Office Pickup → Rishikesh Jump Site',
        inclusions,
        exclusions: ['Personal meals & extra video copies outside standard package'],
        importantLines,
        itinerary: '',
        conditions: `${config.openDaysHeadline || 'Open All 7 Days'}. ${
          config.openDaysDetails || 'Weather permitting.'
        } Final slot confirmation happens after admin payment verification.`,
        isAvailable: activity.active,
        unavailableMessage: '',
      };
    }

    // kind === 'bike'
    const v = target.vehicle;
    const inclusions = [
      v.helmetAvailability || 'Clean Helmet Included',
      `Fuel Policy: ${v.fuelPolicy || 'Return with same fuel level'}`,
      ...(v.features || []),
    ].filter(Boolean);

    const importantLines = [
      `Brand & Model: ${v.brand} ${v.model} (${VEHICLE_CATEGORY_LABELS[v.category]})`,
      `Minimum Rider Age: ${v.minAge}+ years`,
      v.requiresDrivingLicence
        ? 'Valid Driving Licence (Front & Back) is mandatory for handover.'
        : 'Valid Government Photo ID is required for handover.',
      `Refundable Security Deposit: ${formatINR(v.securityDeposit)} (returned on safe vehicle return).`,
    ];

    const conditions = [
      v.rentalTerms?.trim() || DEFAULT_RENTAL_TERMS,
      v.depositRefundPolicy?.trim() || DEFAULT_DEPOSIT_REFUND_POLICY,
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      categoryLabel: `Bike & Scooty Rental · ${VEHICLE_CATEGORY_LABELS[v.category]}`,
      title: v.name,
      shortDescription: v.description || `${v.brand} ${v.model} available for self-ride in Rishikesh.`,
      fullDescription: '',
      priceDisplay: v.perDayPrice > 0 ? formatINR(v.perDayPrice) : 'Contact Desk',
      priceSubtext:
        v.perDayPrice > 0
          ? v.perHourPrice && v.perHourPrice > 0
            ? `per day · or ${formatINR(v.perHourPrice)}/hr`
            : 'per day'
          : 'Confirm with Laxman Jhula desk',
      duration: `Deposit: ${formatINR(v.securityDeposit)} (Refundable)`,
      location: v.pickupLocation || settings.address || 'Laxman Jhula, Rishikesh',
      inclusions,
      exclusions: ['Fuel during ride', 'Traffic challans or damage beyond normal wear'],
      importantLines,
      itinerary: '',
      conditions,
      isAvailable: v.availabilityStatus === 'available',
      unavailableMessage:
        v.availabilityStatus === 'maintenance'
          ? 'This vehicle is currently under maintenance.'
          : 'This vehicle is currently unavailable.',
    };
  }, [target, selectedPackage, settings.address]);

  const lockedBikeDates = useMemo(() => {
    if (target.kind !== 'bike') return new Set<string>();
    return new Set(
      target.dateLocks
        .filter((l) => l.vehicleId === target.vehicle.id)
        .map((l) => l.date)
    );
  }, [target]);

  const blockedBungeeDates = useMemo(() => {
    if (target.kind !== 'bungee') return new Set<string>();
    return new Set(target.config.blockedDates || []);
  }, [target]);

  return (
    <div className="min-h-screen bg-[#F4F8FC] pb-28 sm:pb-16 page-fade">
      {/* Top Sticky Sub-Header */}
      <div className="sticky top-0 z-30 bg-[#0B2545] text-white border-b border-white/10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-white hover:text-[#F5B700] transition-colors cursor-pointer min-h-[40px] pr-2"
          >
            <ArrowLeft className="w-4 h-4 text-[#F5B700]" />
            BACK
          </button>
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F5B700] truncate">
            Service Details
          </span>
          <span className="text-xs font-mono-tabular font-bold text-white/90 shrink-0">
            {viewData.priceDisplay}
          </span>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 space-y-5">
        {/* 1. MEDIA CARD (Large Main Photo Gallery + Video Preview if configured) */}
        <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="relative aspect-[16/9] sm:aspect-[16/8] bg-[#071B33] overflow-hidden">
            {mediaMode === 'video' && videoUrl ? (
              <video
                src={videoUrl}
                controls
                playsInline
                poster={images[0]}
                className="w-full h-full object-cover bg-black"
              />
            ) : (
              <SafeImage
                src={images[activePhotoIdx] || images[0]}
                alt={viewData.title}
                fallbackTitle={viewData.title}
                width={1080}
                height={600}
                className="w-full h-full object-cover"
              />
            )}

            <span className="absolute top-3 left-3 px-3 py-1 rounded-xl bg-[#0B2545]/90 text-[#F5B700] text-[11px] font-bold backdrop-blur-xs">
              {viewData.categoryLabel}
            </span>

            {videoUrl && (
              <div className="absolute top-3 right-3 inline-flex items-center gap-1 p-1 rounded-xl bg-[#0B2545]/85 backdrop-blur-xs border border-white/15">
                <button
                  type="button"
                  onClick={() => setMediaMode('photo')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    mediaMode === 'photo'
                      ? 'bg-[#F5B700] text-[#0B2545]'
                      : 'text-white hover:bg-white/10'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Photos
                </button>
                <button
                  type="button"
                  onClick={() => setMediaMode('video')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    mediaMode === 'video'
                      ? 'bg-[#F5B700] text-[#0B2545]'
                      : 'text-white hover:bg-white/10'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Video
                </button>
              </div>
            )}
          </div>

          {images.length > 1 && mediaMode === 'photo' && (
            <div className="flex items-center gap-2 p-3 bg-slate-50 border-t border-slate-100 overflow-x-auto">
              {images.map((img, idx) => (
                <button
                  key={`${img.slice(0, 24)}-${idx}`}
                  type="button"
                  onClick={() => setActivePhotoIdx(idx)}
                  className={`w-20 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition ${
                    activePhotoIdx === idx
                      ? 'border-[#0B2545] ring-2 ring-[#F5B700]/60'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <SafeImage
                    src={img}
                    alt={`${viewData.title} photo ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Service Name, Price & Short Description */}
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B2545] leading-tight">
                  {viewData.title}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 flex items-start gap-1.5">
                  <MapPin className="w-4 h-4 text-[#D99B16] shrink-0 mt-0.5" />
                  <span>{viewData.location}</span>
                </p>
              </div>

              <div className="sm:text-right rounded-2xl bg-[#0B2545] text-white px-4 py-3 shrink-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#F5B700]">
                  Price / कीमत
                </p>
                <p className="font-mono-tabular text-xl sm:text-2xl font-extrabold text-white">
                  {viewData.priceDisplay}
                </p>
                <p className="text-[11px] text-slate-300">{viewData.priceSubtext}</p>
              </div>
            </div>

            {viewData.shortDescription && (
              <p className="text-sm sm:text-base text-slate-700 leading-relaxed">
                {viewData.shortDescription}
              </p>
            )}
            {viewData.fullDescription && (
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                {viewData.fullDescription}
              </p>
            )}

            {/* Quick Highlight Chips */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              {viewData.duration && (
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3 flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-[#D99B16] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      {target.kind === 'bike' ? 'Security Deposit' : 'Duration'}
                    </p>
                    <p className="text-xs font-bold text-[#0B2545] truncate">{viewData.duration}</p>
                  </div>
                </div>
              )}
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3 flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#D99B16] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Location
                  </p>
                  <p className="text-xs font-bold text-[#0B2545] truncate">{viewData.location}</p>
                </div>
              </div>
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3 flex items-center gap-2.5">
                {target.kind === 'bike' ? (
                  <HardHat className="w-4 h-4 text-[#D99B16] shrink-0" />
                ) : (
                  <Users className="w-4 h-4 text-[#D99B16] shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {target.kind === 'bike' ? 'Helmet & Fuel' : 'Eligibility'}
                  </p>
                  <p className="text-xs font-bold text-[#0B2545] truncate">
                    {target.kind === 'bike'
                      ? target.vehicle.helmetAvailability
                      : target.kind === 'service' && target.service.minAge > 1
                        ? `${target.service.minAge}+ years`
                        : target.kind === 'bungee'
                          ? '12+ yrs · 40–110 kg'
                          : 'All ages welcome'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. PACKAGE SELECTOR (for Services with packages) */}
        {target.kind === 'service' && servicePackages.length > 0 && (
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-3 shadow-xs">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B2545]">
                Choose Package / पैकेज चुनें
              </h2>
              <p className="text-xs text-slate-500">
                Select a package option before continuing to the booking form.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {servicePackages.map((pkg) => {
                const chosen = selectedPackage?.id === pkg.id;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setSelectedPackageId(pkg.id)}
                    className={`text-left p-4 rounded-2xl border-2 transition cursor-pointer ${
                      chosen
                        ? 'border-[#0B2545] bg-[#EFF6FF]'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-sm text-[#0B2545]">{pkg.name}</span>
                      <span className="font-mono-tabular font-extrabold text-sm text-[#0B2545] whitespace-nowrap">
                        {pkg.price > 0 ? formatINR(pkg.price) : 'On Request'}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-[#D99B16] mt-0.5">
                      {pricingUnitLabel(pkg.pricingUnit)}
                      {pkg.duration ? ` • ${pkg.duration}` : ''}
                    </p>
                    {pkg.description && (
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        {pkg.description}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. KYA-KYA INCLUDED HAI & EXCLUSIONS */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-3xl border border-emerald-200 p-5 space-y-3 shadow-xs">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              What&apos;s Included / क्या-क्या शामिल है
            </h2>
            {viewData.inclusions.length > 0 ? (
              <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
                {viewData.inclusions.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">
                All standard service essentials and local Rishikesh desk support included.
              </p>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 shadow-xs">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
              <Info className="w-5 h-5 text-[#D99B16]" />
              Important Information / ज़रूरी जानकारी
            </h2>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
              {viewData.importantLines.length > 0 ? (
                viewData.importantLines.map((line, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-[#D99B16] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))
              ) : (
                <li className="text-slate-500">
                  Carry a valid photo ID and arrive 15 minutes before reporting time.
                </li>
              )}
            </ul>

            {target.kind === 'bike' && (
              <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-600">
                <Fuel className="w-4 h-4 text-[#0B2545] shrink-0" />
                <span>
                  <strong>Fuel Policy:</strong> {target.vehicle.fuelPolicy}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* 4. AVAILABLE DATES */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-3 shadow-xs">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#D99B16]" />
            Available Dates / उपलब्ध तारीखें
          </h2>

          {target.kind === 'service' ? (
            target.service.availableDates?.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {target.service.availableDates.slice(0, 14).map((d) => (
                  <span
                    key={d}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-mono-tabular font-bold"
                  >
                    {formatIsoShort(d)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-slate-600">
                Open daily (weather permitting). Choose your preferred date on the next step.
                {target.initialDate ? (
                  <span className="ml-1.5 font-bold text-[#0B2545]">
                    Selected: {formatIsoShort(target.initialDate)}
                  </span>
                ) : null}
              </p>
            )
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {nextTenDays.map((day) => {
                  const isBlocked =
                    target.kind === 'bike'
                      ? lockedBikeDates.has(day.iso)
                      : blockedBungeeDates.has(day.iso);
                  return (
                    <div
                      key={day.iso}
                      className={`rounded-2xl border px-3 py-2 text-center ${
                        isBlocked
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      <p className="text-[10px] font-bold uppercase opacity-75">{day.dayShort}</p>
                      <p className="text-xs font-mono-tabular font-extrabold">{day.label}</p>
                      <p className="text-[10px] font-bold mt-0.5">
                        {isBlocked ? 'Booked / Off' : 'Available'}
                      </p>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">
                Live dates synced from Firestore. You can pick any available date in the booking form.
              </p>
            </div>
          )}
        </section>

        {/* Optional Itinerary */}
        {viewData.itinerary && (
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-2 shadow-xs">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#D99B16]" />
              Plan &amp; Highlights
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {viewData.itinerary}
            </p>
          </section>
        )}

        {/* 5. BOOKING CONDITIONS */}
        <section className="bg-white rounded-3xl border border-amber-200 p-5 sm:p-6 space-y-2 shadow-xs">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            Booking Conditions / बुकिंग शर्तें
          </h2>
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
            {viewData.conditions}
          </p>
        </section>

        {!viewData.isAvailable && viewData.unavailableMessage && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs sm:text-sm font-semibold text-rose-800">
            {viewData.unavailableMessage}
          </div>
        )}

        {/* DESKTOP BOTTOM ACTION BAR */}
        <div className="hidden sm:flex items-center justify-between gap-4 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[48px] px-6 py-3 rounded-2xl border-2 border-slate-300 hover:border-[#0B2545] text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <ArrowLeft className="w-4 h-4" />
            BACK
          </button>

          <button
            type="button"
            disabled={!viewData.isAvailable}
            onClick={() => onContinue(selectedPackage)}
            className="min-h-[48px] px-8 py-3 rounded-2xl bg-[#F5B700] hover:bg-[#e5aa00] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
          >
            CONTINUE TO BOOKING
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* MOBILE STICKY BOTTOM ACTION BAR (BACK + CONTINUE TO BOOKING) */}
      <div className="sm:hidden fixed bottom-16 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2.5 shadow-lg">
        <div className="max-w-5xl mx-auto grid grid-cols-12 gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="col-span-4 min-h-[46px] px-3 py-2.5 rounded-xl border-2 border-slate-300 text-[#0B2545] font-display font-extrabold text-xs inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            BACK
          </button>
          <button
            type="button"
            disabled={!viewData.isAvailable}
            onClick={() => onContinue(selectedPackage)}
            className="col-span-8 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] disabled:bg-slate-200 disabled:text-slate-500 text-[#0B2545] font-display font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            CONTINUE TO BOOKING
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
