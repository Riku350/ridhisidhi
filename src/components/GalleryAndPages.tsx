import React, { lazy, Suspense, useMemo, useState } from 'react';
import { Award, Mail, MapPin, MessageCircle, Navigation, Phone, ShieldCheck, UserCheck, X } from 'lucide-react';
import type { GalleryCategory, GalleryPhoto, WebsiteSettings } from '../types/models';
import { OFFICIAL_LOCATION } from '../lib/defaults';
import { buildTelLink, buildWhatsAppLink } from '../lib/utils';
import { SafeImage } from './SafeImage';

const LocationVisitSection = lazy(() =>
  import('./LocationVisitSection').then((m) => ({ default: m.LocationVisitSection }))
);

interface GallerySectionProps {
  photos: GalleryPhoto[];
  compact?: boolean;
}

const GALLERY_CATEGORIES: { id: 'all' | GalleryCategory; label: string }[] = [
  { id: 'all', label: 'All Moments' },
  { id: 'rafting', label: 'Rafting' },
  { id: 'bungee', label: 'Bungee Jumping' },
  { id: 'camping', label: 'Camping' },
  { id: 'yatra', label: 'Chardham & Yatra' },
  { id: 'ganga_aarti', label: 'Ganga Aarti' },
  { id: 'customer_experience', label: 'Guest Stories' },
];

export function GallerySection({ photos, compact = false }: GallerySectionProps) {
  const [filter, setFilter] = useState<'all' | GalleryCategory>('all');
  const [lightboxPhoto, setLightboxPhoto] = useState<GalleryPhoto | null>(null);

  const visiblePhotos = useMemo(() => {
    const filtered = photos.filter((p) => filter === 'all' || p.category === filter);
    return compact ? filtered.slice(0, 6) : filtered;
  }, [photos, filter, compact]);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-8">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
            Photo Gallery
          </p>
          <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0B2545] tracking-tight mt-1">
            Rishikesh &amp; Himalayan Moments
          </h2>
          <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
            Real glimpses from Ganga rafting rapids, Himalayan jump platforms, riverside camps, and evening Ganga Aarti.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl self-start shadow-2xs">
          {GALLERY_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilter(cat.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === cat.id
                  ? 'bg-[#0B2545] text-[#F5B700]'
                  : 'text-slate-600 hover:text-[#0B2545]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {visiblePhotos.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-slate-500">
          No gallery photos in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visiblePhotos.map((photo) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => setLightboxPhoto(photo)}
              className="group text-left bg-white border border-slate-200 rounded-2xl overflow-hidden transition-all hover:border-[#0B2545]/30 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                <SafeImage
                  src={photo.imageUrl}
                  alt={photo.title}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                />
              </div>
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D99B16]">
                  {photo.category.replace('_', ' ')}
                </p>
                <h3 className="font-display text-base font-bold text-[#0B2545] mt-0.5">
                  {photo.title}
                </h3>
                {photo.caption && (
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">{photo.caption}</p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/88 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="max-w-4xl w-full bg-white rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-[#071B33]">
              <SafeImage
                src={lightboxPhoto.imageUrl}
                alt={lightboxPhoto.title}
                className="w-full max-h-[70vh] object-contain mx-auto"
              />
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Close photo viewer"
                className="absolute top-3 right-3 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-bold text-[#0B2545]">
                  {lightboxPhoto.title}
                </h3>
                {lightboxPhoto.caption && (
                  <p className="text-sm text-slate-600 mt-1">{lightboxPhoto.caption}</p>
                )}
              </div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#D99B16] shrink-0">
                {lightboxPhoto.category.replace('_', ' ')}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function ContactAndAboutPage({
  settings,
  mode,
}: {
  settings: WebsiteSettings;
  mode: 'about' | 'contact' | 'privacy' | 'terms' | 'refund';
}) {
  const ownerName = settings.ownerName?.trim() || 'PREM SAGAR KUSHWAHA';

  if (mode === 'privacy' || mode === 'terms' || mode === 'refund') {
    const title =
      mode === 'privacy'
        ? 'Privacy & Document Protection Policy'
        : mode === 'terms'
        ? 'Terms & Conditions'
        : 'Cancellation & Refund Policy';
    const body =
      mode === 'privacy'
        ? settings.privacyPolicy
        : mode === 'terms'
        ? settings.termsPolicy
        : settings.refundPolicy;

    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D99B16]">
          <ShieldCheck className="w-4 h-4 text-[#0B2545]" />
          <span>{settings.businessName} • Official Policy</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#0B2545] tracking-tight">
          {title}
        </h1>
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-base text-slate-700 leading-relaxed whitespace-pre-line shadow-xs">
          {body}
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 space-y-10">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#0B2545] to-[#134074] rounded-3xl p-6 sm:p-10 text-white shadow-md">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
          {mode === 'about' ? 'About Our Rishikesh Desk' : 'Direct Rishikesh Desk'}
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold mt-1.5 tracking-tight">
          {mode === 'about' ? `About ${settings.businessName}` : 'Contact & Location'}
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-200 leading-relaxed max-w-3xl">
          {settings.aboutText}
        </p>

        {/* Owner Leadership Card */}
        <div className="mt-6 inline-flex flex-wrap items-center gap-4 bg-white/10 border border-white/15 rounded-2xl px-5 py-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center shrink-0">
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
              Owner &amp; Founder
            </p>
            <p className="font-display text-lg font-bold text-white">{ownerName}</p>
            <p className="text-xs text-slate-200">
              {settings.businessName} • Tapovan, Laxman Jhula Road, Rishikesh
            </p>
          </div>
        </div>
      </div>

      {/* Direct Contact Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <MessageCircle className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#0B2545]">WhatsApp Desk</h2>
          <p className="font-mono-tabular text-base font-bold text-[#0B2545]">
            +91 {settings.whatsappNumber}
          </p>
          <p className="text-sm text-slate-600">
            Instant WhatsApp support for Rafting, Camping, Bungee, Chardham Yatra &amp; Ticket bookings.
          </p>
          <a
            href={buildWhatsAppLink(settings.whatsappNumber)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-bold text-white bg-[#25D366] rounded-xl hover:bg-[#1ebe5d] transition-colors"
          >
            Chat on WhatsApp
          </a>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
          <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] text-[#0B2545] flex items-center justify-center">
            <Phone className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#0B2545]">Direct Call</h2>
          <p className="font-mono-tabular text-base font-bold text-[#0B2545]">
            +91 {settings.callNumber}
          </p>
          <p className="text-sm text-slate-600">
            Speak directly with {ownerName} &amp; our Laxman Jhula ground operations desk.
          </p>
          <a
            href={buildTelLink(settings.callNumber)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-bold text-white bg-[#0B2545] rounded-xl hover:bg-[#134074] transition-colors"
          >
            Call {settings.callNumber}
          </a>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-[#D99B16] flex items-center justify-center">
            <MapPin className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#0B2545]">Rishikesh Office</h2>
          <p className="text-sm font-medium text-slate-800 leading-relaxed">
            {OFFICIAL_LOCATION.address}
          </p>
          <p className="text-xs font-mono-tabular font-semibold text-[#0B2545]">
            Google Plus Code: {OFFICIAL_LOCATION.plusCode}
          </p>
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#D99B16]" />
            Managed by {ownerName}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href={OFFICIAL_LOCATION.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#e5aa00] transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              Get Directions
            </a>
            <a
              href={`mailto:${settings.email}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B2545] hover:underline break-all"
            >
              <Mail className="w-3.5 h-3.5 shrink-0 text-[#D99B16]" />
              {settings.email}
            </a>
          </div>
        </div>
      </div>

      {/* Interactive Google Map & Visit Us Section */}
      <Suspense
        fallback={
          <div className="h-[360px] rounded-3xl bg-white border border-slate-200 animate-pulse" />
        }
      >
        <LocationVisitSection settings={settings} variant="contact" />
      </Suspense>
    </section>
  );
}
