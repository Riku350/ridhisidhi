import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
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

export function getServiceLowestRate(
  service: ServiceItem,
  packages: ServicePackage[]
): { price: number; unit: ServiceItem['pricingUnit']; configured: boolean } {
  const svcPkgs = packages.filter((p) => p.serviceId === service.id && p.active && p.price > 0);
  if (svcPkgs.length > 0) {
    const lowest = svcPkgs.reduce((min, cur) => (cur.price < min.price ? cur : min), svcPkgs[0]);
    return { price: lowest.price, unit: lowest.pricingUnit, configured: true };
  }
  if (service.basePrice > 0) {
    return { price: service.basePrice, unit: service.pricingUnit, configured: true };
  }
  return { price: 0, unit: service.pricingUnit, configured: false };
}

function TransportVisualHeader({ service }: { service: ServiceItem }) {
  const Icon = service.slug.includes('train')
    ? Train
    : service.slug.includes('flight')
    ? Plane
    : service.slug.includes('bus')
    ? Bus
    : service.slug.includes('guide')
    ? Compass
    : MapPin;

  return (
    <div className="aspect-[4/3] w-full bg-gradient-to-br from-[#0B2545] via-[#134074] to-[#071B33] p-5 flex flex-col justify-between text-white">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
          {service.formType === 'ticket' ? 'Assisted Ticket Desk' : 'Local Travel Desk'}
        </span>
        <span className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
          <Icon className="w-5 h-5 text-[#F5B700]" />
        </span>
      </div>
      <div>
        <h3 className="font-display text-xl font-bold text-white leading-tight">{service.name}</h3>
        <p className="text-xs text-slate-300 mt-1">
          {service.duration || 'Rishikesh & All-India Routes'}
        </p>
      </div>
    </div>
  );
}

export interface ServiceCardProps {
  service: ServiceItem;
  packages: ServicePackage[];
  onViewDetails: (service: ServiceItem) => void;
  onBookService: (service: ServiceItem, pkg: ServicePackage | null) => void;
}

export const ServiceCard: React.FC<ServiceCardProps> = ({
  service,
  packages,
  onViewDetails,
  onBookService,
}) => {
  const svcPkgs = packages.filter((p) => p.serviceId === service.id && p.active);
  const rateInfo = getServiceLowestRate(service, packages);
  const primaryImage = service.images?.[0];

  return (
    <motion.article
      whileHover={{ y: -4 }}
      transition={{ duration: 0.2 }}
      className="group bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col shadow-xs hover:shadow-xl hover:border-[#0B2545]/25 transition-shadow"
    >
      <button
        type="button"
        onClick={() => onViewDetails(service)}
        className="text-left block w-full overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0B2545]"
      >
        {primaryImage ? (
          <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 relative">
            <SafeImage
              src={primaryImage}
              alt={service.name}
              fallbackTitle={service.name}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
            />
          </div>
        ) : (
          <TransportVisualHeader service={service} />
        )}
      </button>

      <div className="p-5 flex-1 flex flex-col">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#D99B16] uppercase tracking-wider mb-1.5">
          <span>
            {service.category === 'spiritual'
              ? 'Spiritual & Yatra'
              : service.category === 'transport'
              ? 'Travel & Tickets'
              : 'Adventure'}
          </span>
          {service.duration && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                •
              </span>
              <span className="text-slate-500 normal-case font-medium">{service.duration}</span>
            </>
          )}
        </div>

        <h3 className="font-display text-lg sm:text-xl font-bold text-[#0B2545] tracking-tight leading-snug">
          {service.name}
        </h3>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed flex-1 line-clamp-3">
          {service.shortDescription}
        </p>

        {service.formType === 'ticket' && (
          <p className="mt-3 text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2 leading-snug">
            Subject to actual carrier availability and official ticket confirmation.
          </p>
        )}

        <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
          {/* Show Starting Price ONLY if configured by admin */}
          {rateInfo.configured ? (
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-slate-500">Starting from</span>
              <div className="flex items-baseline gap-1">
                <span className="font-mono-tabular text-lg font-extrabold text-[#0B2545]">
                  {formatINR(rateInfo.price)}
                </span>
                <span className="text-xs text-slate-500">{pricingUnitLabel(rateInfo.unit)}</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{svcPkgs.length > 0 ? `${svcPkgs.length} packages` : 'Custom Rishikesh Tariff'}</span>
              <span className="font-semibold text-[#0B2545]">Rate confirmed by desk</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onViewDetails(service)}
              className="min-h-[42px] px-3 py-2 text-xs font-bold text-[#0B2545] border border-slate-300 rounded-xl hover:bg-[#EFF6FF] hover:border-[#0B2545]/40 transition-colors cursor-pointer"
            >
              View Details
            </button>
            <button
              type="button"
              onClick={() => onBookService(service, svcPkgs[0] || null)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#ffca2c] active:scale-[0.98] transition-all cursor-pointer shadow-2xs"
            >
              <span>Book Now</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );
};

export interface ServiceDetailModalProps {
  service: ServiceItem;
  packages: ServicePackage[];
  onClose: () => void;
  onBookService: (service: ServiceItem, pkg: ServicePackage | null) => void;
}

export const ServiceDetailModal: React.FC<ServiceDetailModalProps> = ({
  service,
  packages,
  onClose,
  onBookService,
}) => {
  const inspectedPackages = useMemo(
    () => packages.filter((p) => p.serviceId === service.id && p.active),
    [packages, service.id]
  );
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [chosenPackageId, setChosenPackageId] = useState<string>(inspectedPackages[0]?.id || '');
  const selectedPkg =
    inspectedPackages.find((p) => p.id === chosenPackageId) || inspectedPackages[0] || null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-detail-heading"
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto border border-slate-200 shadow-2xl">
        <div className="sticky top-0 z-10 bg-[#0B2545] text-white px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              {service.category} • {service.duration || 'Rishikesh Experience'}
            </p>
            <h3 id="service-detail-heading" className="font-display text-xl sm:text-2xl font-bold">
              {service.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close service details"
            className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-7">
          {service.images && service.images.length > 0 && (
            <div className="space-y-3">
              <div className="aspect-[16/9] w-full rounded-2xl overflow-hidden bg-slate-100">
                <SafeImage
                  src={service.images[activePhotoIndex] || service.images[0]}
                  alt={service.name}
                  className="w-full h-full object-cover"
                />
              </div>
              {service.images.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {service.images.map((img, i) => (
                    <button
                      key={`${img}-${i}`}
                      type="button"
                      onClick={() => setActivePhotoIndex(i)}
                      className={`w-20 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                        activePhotoIndex === i
                          ? 'border-[#0B2545]'
                          : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                    >
                      <SafeImage
                        src={img}
                        alt={`${service.name} view ${i + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-4">
            <p className="text-sm sm:text-base text-slate-700 leading-relaxed">{service.description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-[#F4F8FC] border border-blue-100">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Clock className="w-4 h-4 text-[#D99B16]" />
                  <span>Time Slots</span>
                </div>
                <p className="mt-1 text-sm font-bold text-[#0B2545]">
                  {service.timeSlots?.length
                    ? service.timeSlots.join(', ')
                    : 'Flexible / Confirmed on booking'}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F4F8FC] border border-blue-100">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Users className="w-4 h-4 text-[#D99B16]" />
                  <span>Minimum Age</span>
                </div>
                <p className="mt-1 text-sm font-bold text-[#0B2545]">
                  {service.minAge > 1 ? `${service.minAge} years & above` : 'All age groups welcome'}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F4F8FC] border border-blue-100">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Calendar className="w-4 h-4 text-[#D99B16]" />
                  <span>Availability</span>
                </div>
                <p className="mt-1 text-sm font-bold text-[#0B2545]">
                  {service.availableDates?.length
                    ? `${service.availableDates.length} scheduled dates`
                    : 'Open daily (weather permitting)'}
                </p>
              </div>
            </div>
          </div>

          {/* Packages */}
          <div className="space-y-3">
            <h4 className="font-display text-lg font-bold text-[#0B2545]">Available Packages</h4>
            {inspectedPackages.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {inspectedPackages.map((pkg) => {
                  const isChosen = (selectedPkg?.id || '') === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setChosenPackageId(pkg.id)}
                      className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                        isChosen
                          ? 'border-[#0B2545] bg-[#EFF6FF]'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-[#0B2545] text-sm">{pkg.name}</span>
                        <span className="font-mono-tabular text-base font-extrabold text-[#0B2545] whitespace-nowrap">
                          {pkg.price > 0 ? formatINR(pkg.price) : 'On Request'}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#D99B16] mt-0.5">
                        {pricingUnitLabel(pkg.pricingUnit)}
                        {pkg.duration ? ` • ${pkg.duration}` : ''}
                      </p>
                      <p className="text-xs text-slate-600 mt-2 leading-relaxed">{pkg.description}</p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#F4F8FC] border border-blue-100 text-sm text-slate-700">
                {service.basePrice > 0
                  ? `Standard Tariff: ${formatINR(service.basePrice)} ${pricingUnitLabel(service.pricingUnit)}`
                  : 'Custom Rishikesh rates — proceed to book and our desk will confirm your exact package.'}
              </div>
            )}
          </div>

          {service.itinerary && (
            <div className="space-y-2">
              <h4 className="font-display text-lg font-bold text-[#0B2545]">Itinerary &amp; Experience Flow</h4>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {service.itinerary}
              </p>
            </div>
          )}

          {(service.inclusions?.length > 0 || service.exclusions?.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {service.inclusions?.length > 0 && (
                <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200">
                  <h5 className="text-sm font-bold text-emerald-950 mb-2.5">Inclusions</h5>
                  <ul className="space-y-1.5 text-sm text-slate-700">
                    {service.inclusions.map((inc, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{inc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {service.exclusions?.length > 0 && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <h5 className="text-sm font-bold text-[#0B2545] mb-2.5">Exclusions</h5>
                  <ul className="space-y-1.5 text-sm text-slate-600">
                    {service.exclusions.map((exc, idx) => (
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {service.instructions && (
              <div className="p-4 rounded-2xl border border-slate-200 bg-white">
                <div className="flex items-center gap-2 text-sm font-bold text-[#0B2545] mb-1.5">
                  <Info className="w-4 h-4 text-[#D99B16]" />
                  Important Instructions
                </div>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{service.instructions}</p>
              </div>
            )}
            {service.safetyRequirements && (
              <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-950 mb-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700" />
                  Age &amp; Safety Requirements
                </div>
                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                  {service.safetyRequirements}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 sm:px-6 py-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="text-sm text-slate-600">
            {selectedPkg && selectedPkg.price > 0 ? (
              <span>
                Selected: <strong className="text-[#0B2545]">{selectedPkg.name}</strong> •{' '}
                <span className="font-mono-tabular font-extrabold text-[#0B2545]">
                  {formatINR(selectedPkg.price)}
                </span>{' '}
                {pricingUnitLabel(selectedPkg.pricingUnit)}
              </span>
            ) : (
              <span>No login required — fast guided booking.</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onBookService(service, selectedPkg);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 text-sm font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#ffca2c] transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            Book {service.name}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface ServiceCatalogProps {
  services: ServiceItem[];
  packages: ServicePackage[];
  initialCategory?: 'all' | ServiceCategory;
  onBookService: (service: ServiceItem, pkg: ServicePackage | null) => void;
  title?: string;
  subtitle?: string;
}

export function ServiceCatalog({
  services,
  packages,
  initialCategory = 'all',
  onBookService,
  title = 'Explore Rishikesh Services',
  subtitle = 'Choose an adventure activity, spiritual yatra, or travel service to view full details and book directly.',
}: ServiceCatalogProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | ServiceCategory>(initialCategory);
  const [inspectingService, setInspectingService] = useState<ServiceItem | null>(null);

  const activeServices = useMemo(
    () =>
      services.filter(
        (s) => s.active && (selectedCategory === 'all' || s.category === selectedCategory)
      ),
    [services, selectedCategory]
  );

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-8">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
            Riddhi Siddhi Yatra Club
          </p>
          <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0B2545] tracking-tight mt-1">
            {title}
          </h2>
          <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">{subtitle}</p>
        </div>

        <div
          role="tablist"
          aria-label="Service categories"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl self-start md:self-auto shadow-2xs"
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
              className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === tab.id
                  ? 'bg-[#0B2545] text-[#F5B700]'
                  : 'text-slate-600 hover:text-[#0B2545]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeServices.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-slate-500">
          No active services available in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {activeServices.map((service) => (
            <ServiceCard
              key={service.id}
              service={service}
              packages={packages}
              onViewDetails={(s) => setInspectingService(s)}
              onBookService={onBookService}
            />
          ))}
        </div>
      )}

      {inspectingService && (
        <ServiceDetailModal
          service={inspectingService}
          packages={packages}
          onClose={() => setInspectingService(null)}
          onBookService={onBookService}
        />
      )}
    </section>
  );
}
