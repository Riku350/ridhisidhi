import React, { useMemo, useState } from 'react';
import { Mail, MapPin, MessageCircle, Phone, ShieldCheck, X } from 'lucide-react';
import type { GalleryCategory, GalleryPhoto, WebsiteSettings } from '../types/models';
import { buildTelLink, buildWhatsAppLink } from '../lib/utils';
import { SafeImage } from './SafeImage';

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
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900 tracking-tight">
            Rishikesh & Himalayan Visual Journal
          </h2>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">
            Real moments from Ganga rafting rapids, Himalayan jump platforms, riverside camps, and sacred evening aartis.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {GALLERY_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilter(cat.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === cat.id
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {visiblePhotos.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          No gallery photos in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {visiblePhotos.map((photo) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => setLightboxPhoto(photo)}
              className="group text-left bg-white border border-slate-200 rounded-xl overflow-hidden transition-all hover:border-slate-300 hover:shadow-md cursor-pointer"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                <SafeImage
                  src={photo.imageUrl}
                  alt={photo.title}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500 capitalize">{photo.category.replace('_', ' ')}</p>
                <h3 className="font-display text-base font-semibold text-slate-900 mt-0.5">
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
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="max-w-4xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-slate-950">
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
                <h3 className="font-display text-xl font-semibold text-slate-900">{lightboxPhoto.title}</h3>
                {lightboxPhoto.caption && (
                  <p className="text-sm text-slate-600 mt-1">{lightboxPhoto.caption}</p>
                )}
              </div>
              <span className="text-xs text-slate-500 capitalize shrink-0">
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
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-6">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-[#0B4F6C]" />
          <span>{settings.businessName} · Official Policy</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900 tracking-tight">
          {title}
        </h1>
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-base text-slate-700 leading-relaxed whitespace-pre-line">
          {body}
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-12">
      <div className="max-w-3xl">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900 tracking-tight">
          {mode === 'about' ? `About ${settings.businessName}` : 'Contact Our Rishikesh Travel Desk'}
        </h1>
        <p className="mt-4 text-base text-slate-600 leading-relaxed">
          {settings.aboutText}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <MessageCircle className="w-6 h-6 text-[#146C43]" />
          <h2 className="font-display text-xl font-semibold text-slate-900">WhatsApp Desk</h2>
          <p className="font-mono-tabular text-base font-semibold text-slate-900">
            {settings.whatsappNumber}
          </p>
          <p className="text-sm text-slate-600">
            Fastest response for custom group rafting, Chardham itineraries, and ticket quotes.
          </p>
          <a
            href={buildWhatsAppLink(settings.whatsappNumber)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937] transition-colors"
          >
            Chat on WhatsApp
          </a>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <Phone className="w-6 h-6 text-[#0B4F6C]" />
          <h2 className="font-display text-xl font-semibold text-slate-900">Direct Phone Line</h2>
          <p className="font-mono-tabular text-base font-semibold text-slate-900">
            {settings.callNumber}
          </p>
          <p className="text-sm text-slate-600">
            Speak directly with our Laxman Jhula ground coordinator for immediate assistance.
          </p>
          <a
            href={buildTelLink(settings.callNumber)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] transition-colors"
          >
            Call {settings.callNumber}
          </a>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <MapPin className="w-6 h-6 text-amber-600" />
          <h2 className="font-display text-xl font-semibold text-slate-900">Rishikesh Office</h2>
          <p className="text-sm text-slate-700 leading-relaxed">{settings.address}</p>
          <a
            href={`mailto:${settings.email}`}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#0B4F6C] hover:underline break-all"
          >
            <Mail className="w-4 h-4 shrink-0" />
            {settings.email}
          </a>
        </div>
      </div>
    </section>
  );
}
