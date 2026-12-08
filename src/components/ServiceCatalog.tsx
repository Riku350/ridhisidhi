import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bus,
  Calendar,
  Check,
  Clock,
  Compass,
  Info,
  MapPin,
  Plane,
  ShieldAlert,
  Train,
  Users,
  X,
} from 'lucide-react';
import type { ServiceCategory, ServiceItem, ServicePackage } from '../types/models';
import { formatINR, pricingUnitLabel } from '../lib/utils';
import { SafeImage } from './SafeImage';

interface ServiceCatalogProps {
  services: ServiceItem[];
  packages: ServicePackage[];
  initialCategory?: 'all' | ServiceCategory;
  onBookService: (service: ServiceItem, pkg: ServicePackage | null) => void;
  title?: string;
  subtitle?: string;
}

function TransportVisualHeader({ service }: { service: ServiceItem }) {
  const Icon =
    service.slug.includes('train')
      ? Train
      : service.slug.includes('flight')
        ? Plane
        : service.slug.includes('bus')
          ? Bus
          : service.slug.includes('guide')
            ? Compass
            : MapPin;

  return (
    <div className="h-48 w-full bg-gradient-to-br from-[#0B4F6C] via-[#10455B] to-[#0B1C26] p-6 flex flex-col justify-between text-white">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-sky-200 tracking-wide">
          {service.formType === 'ticket' ? 'Assisted Ticket Desk' : 'Local Travel Desk'}
        </span>
        <Icon className="w-6 h-6 text-amber-300" />
      </div>
      <div>
        <h3 className="font-display text-xl font-semibold text-white">{service.name}</h3>
        <p className="text-xs text-slate-300 mt-1">{service.duration || 'Rishikesh & All-India Routes'}</p>
      </div>
    </div>
  );
}

export function ServiceCatalog({
  services,
  packages,
  initialCategory = 'all',
  onBookService,
  title = 'Curated Rishikesh Experiences & Travel Services',
  subtitle = 'Select any adventure activity, Himalayan pilgrimage, or travel service to inspect itineraries, safety notes, and live rates.',
}: ServiceCatalogProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | ServiceCategory>(initialCategory);
  const [inspectingService, setInspectingService] = useState<ServiceItem | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [chosenPackageId, setChosenPackageId] = useState<string>('');

  const activeServices = useMemo(
    () =>
      services.filter(
        (s) => s.active && (selectedCategory === 'all' || s.category === selectedCategory)
      ),
    [services, selectedCategory]
  );

  const getPackagesForService = (serviceId: string) =>
    packages.filter((p) => p.serviceId === serviceId && p.active);

  const getLowestPrice = (service: ServiceItem): { price: number; unit: ServiceItem['pricingUnit']; configured: boolean } => {
    const svcPkgs = getPackagesForService(service.id).filter((p) => p.price > 0);
    if (svcPkgs.length > 0) {
      const lowest = svcPkgs.reduce((min, cur) => (cur.price < min.price ? cur : min), svcPkgs[0]);
      return { price: lowest.price, unit: lowest.pricingUnit, configured: true };
    }
    if (service.basePrice > 0) {
      return { price: service.basePrice, unit: service.pricingUnit, configured: true };
    }
    return { price: 0, unit: service.pricingUnit, configured: false };
  };

  const openInspector = (service: ServiceItem) => {
    setInspectingService(service);
    setActivePhotoIndex(0);
    const svcPkgs = getPackagesForService(service.id);
    setChosenPackageId(svcPkgs[0]?.id || '');
  };

  const inspectedPackages = inspectingService ? getPackagesForService(inspectingService.id) : [];
  const selectedPkg = inspectedPackages.find((p) => p.id === chosenPackageId) || inspectedPackages[0] || null;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900 tracking-tight">
            {title}
          </h2>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">{subtitle}</p>
        </div>

        {/* Interactive Category Filter Control */}
        <div
          role="tablist"
          aria-label="Service categories"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start md:self-auto"
        >
          {(
            [
              { id: 'all', label: 'All Services' },
              { id: 'adventure', label: 'Adventure' },
              { id: 'spiritual', label: 'Spiritual & Yatra' },
              { id: 'transport', label: 'Travel & Tickets' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === tab.id}
              onClick={() => setSelectedCategory(tab.id)}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === tab.id
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeServices.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="text-slate-600 text-sm">No active services available in this category yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
          {activeServices.map((service) => {
            const rateInfo = getLowestPrice(service);
            const svcPkgs = getPackagesForService(service.id);
            const primaryImage = service.images?.[0];

            return (
              <article
                key={service.id}
                className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:border-slate-300 hover:shadow-md"
              >
                <button
                  type="button"
                  onClick={() => openInspector(service)}
                  className="text-left block w-full overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0B4F6C]"
                >
                  {primaryImage ? (
                    <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                      <SafeImage
                        src={primaryImage}
                        alt={service.name}
                        fallbackTitle={service.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                  ) : (
                    <TransportVisualHeader service={service} />
                  )}
                </button>

                <div className="p-6 flex-1 flex flex-col">
                  {/* Quiet unboxed metadata line */}
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                    <span className="capitalize">
                      {service.category === 'spiritual'
                        ? 'Spiritual & Yatra'
                        : service.category === 'transport'
                          ? 'Travel & Transport'
                          : 'Adventure'}
                    </span>
                    {service.duration && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{service.duration}</span>
                      </>
                    )}
                    {service.minAge > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Age {service.minAge}+</span>
                      </>
                    )}
                  </div>

                  <h3 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
                    {service.name}
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed flex-1">
                    {service.shortDescription}
                  </p>

                  {service.formType === 'ticket' && (
                    <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200/70 rounded-lg px-3 py-2">
                      Ticket confirmation is subject to actual availability and official booking confirmation.
                    </p>
                  )}

                  <div className="mt-5 pt-4 border-t border-slate-100 flex items-end justify-between gap-4">
                    <div>
                      <span className="block text-xs text-slate-500">
                        {svcPkgs.length > 0 ? `${svcPkgs.length} package${svcPkgs.length > 1 ? 's' : ''}` : 'Tariff'}
                      </span>
                      {rateInfo.configured ? (
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="font-mono-tabular text-lg font-semibold text-slate-950">
                            {formatINR(rateInfo.price)}
                          </span>
                          <span className="text-xs text-slate-500">{pricingUnitLabel(rateInfo.unit)}</span>
                        </div>
                      ) : (
                        <span className="block text-sm font-medium text-[#0B4F6C] mt-0.5">
                          Rate set by desk
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openInspector(service)}
                        className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() => onBookService(service, svcPkgs[0] || null)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Book
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Service Detail Inspector Modal */}
      {inspectingService && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-detail-heading"
        >
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500 capitalize">
                  {inspectingService.category} · {inspectingService.duration || 'Rishikesh Experience'}
                </p>
                <h3
                  id="service-detail-heading"
                  className="font-display text-2xl font-semibold text-slate-900"
                >
                  {inspectingService.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectingService(null)}
                aria-label="Close service details"
                className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-8">
              {/* Photo Showcase */}
              {inspectingService.images && inspectingService.images.length > 0 && (
                <div className="space-y-3">
                  <div className="aspect-[16/9] w-full rounded-xl overflow-hidden bg-slate-100">
                    <SafeImage
                      src={inspectingService.images[activePhotoIndex] || inspectingService.images[0]}
                      alt={inspectingService.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {inspectingService.images.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {inspectingService.images.map((img, i) => (
                        <button
                          key={`${img}-${i}`}
                          type="button"
                          onClick={() => setActivePhotoIndex(i)}
                          className={`w-20 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer ${
                            activePhotoIndex === i ? 'border-[#0B4F6C]' : 'border-transparent opacity-75 hover:opacity-100'
                          }`}
                        >
                          <SafeImage src={img} alt={`${inspectingService.name} view ${i + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Overview & Meta */}
              <div className="space-y-4">
                <p className="text-base text-slate-700 leading-relaxed">{inspectingService.description}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Clock className="w-4 h-4 text-[#0B4F6C]" />
                      <span>Time Slots</span>
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-slate-900">
                      {inspectingService.timeSlots?.length
                        ? inspectingService.timeSlots.join(', ')
                        : 'Flexible / Confirmed on booking'}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Users className="w-4 h-4 text-[#0B4F6C]" />
                      <span>Minimum Age</span>
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-slate-900">
                      {inspectingService.minAge > 1 ? `${inspectingService.minAge} years & above` : 'All age groups welcome'}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Calendar className="w-4 h-4 text-[#0B4F6C]" />
                      <span>Available Dates</span>
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-slate-900">
                      {inspectingService.availableDates?.length
                        ? `${inspectingService.availableDates.length} scheduled dates`
                        : 'Open daily (subject to weather)'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Packages Selector */}
              <div className="space-y-3">
                <h4 className="font-display text-lg font-semibold text-slate-900">Available Packages & Pricing</h4>
                {inspectedPackages.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {inspectedPackages.map((pkg) => {
                      const isChosen = (selectedPkg?.id || '') === pkg.id;
                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          onClick={() => setChosenPackageId(pkg.id)}
                          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                            isChosen
                              ? 'border-[#0B4F6C] bg-[#0B4F6C]/[0.04]'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900 text-sm">{pkg.name}</span>
                            <span className="font-mono-tabular text-base font-semibold text-[#0B4F6C] whitespace-nowrap">
                              {pkg.price > 0 ? formatINR(pkg.price) : 'On Request'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {pricingUnitLabel(pkg.pricingUnit)}
                            {pkg.duration ? ` · ${pkg.duration}` : ''}
                            {pkg.additionalCharges > 0 ? ` · +${formatINR(pkg.additionalCharges)} charges` : ''}
                          </p>
                          <p className="text-xs text-slate-600 mt-2 leading-relaxed">{pkg.description}</p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">Standard Tariff</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {inspectingService.basePrice > 0
                          ? `${formatINR(inspectingService.basePrice)} ${pricingUnitLabel(inspectingService.pricingUnit)}`
                          : 'Admin has not published fixed package tariffs yet — you can still submit a booking request and receive confirmed pricing from our Rishikesh desk.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Itinerary, Inclusions & Exclusions */}
              {inspectingService.itinerary && (
                <div className="space-y-2">
                  <h4 className="font-display text-lg font-semibold text-slate-900">Itinerary & Flow</h4>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {inspectingService.itinerary}
                  </p>
                </div>
              )}

              {(inspectingService.inclusions?.length > 0 || inspectingService.exclusions?.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {inspectingService.inclusions?.length > 0 && (
                    <div className="p-5 rounded-xl bg-emerald-50/50 border border-emerald-200/70">
                      <h5 className="text-sm font-semibold text-emerald-950 mb-3">Inclusions</h5>
                      <ul className="space-y-2 text-sm text-slate-700">
                        {inspectingService.inclusions.map((inc, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                            <span>{inc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {inspectingService.exclusions?.length > 0 && (
                    <div className="p-5 rounded-xl bg-slate-50 border border-slate-200">
                      <h5 className="text-sm font-semibold text-slate-900 mb-3">Exclusions</h5>
                      <ul className="space-y-2 text-sm text-slate-600">
                        {inspectingService.exclusions.map((exc, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                            <span>{exc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Safety, Instructions & Document Notice */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {inspectingService.instructions && (
                  <div className="p-5 rounded-xl border border-slate-200">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
                      <Info className="w-4 h-4 text-[#0B4F6C]" />
                      Important Instructions
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">{inspectingService.instructions}</p>
                  </div>
                )}
                {inspectingService.safetyRequirements && (
                  <div className="p-5 rounded-xl border border-amber-200 bg-amber-50/40">
                    <div className="flex items-center gap-2 text-sm font-semibold text-amber-950 mb-2">
                      <ShieldAlert className="w-4 h-4 text-amber-700" />
                      Age & Safety Requirements
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {inspectingService.safetyRequirements}
                    </p>
                  </div>
                )}
              </div>

              {inspectingService.idRequirementReason && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  <strong className="text-slate-900">Document & Privacy Note:</strong>{' '}
                  {inspectingService.idRequirementReason}
                </div>
              )}
            </div>

            <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="text-sm text-slate-600">
                {selectedPkg && selectedPkg.price > 0 ? (
                  <span>
                    Selected: <strong className="text-slate-900">{selectedPkg.name}</strong> ·{' '}
                    <span className="font-mono-tabular font-semibold text-[#0B4F6C]">
                      {formatINR(selectedPkg.price)}
                    </span>{' '}
                    {pricingUnitLabel(selectedPkg.pricingUnit)}
                  </span>
                ) : (
                  <span>No login required — book directly in 2 quick steps.</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const target = inspectingService;
                  setInspectingService(null);
                  onBookService(target, selectedPkg);
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] transition-colors cursor-pointer whitespace-nowrap"
              >
                Book {inspectingService.name}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
