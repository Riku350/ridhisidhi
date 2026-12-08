import React, { useState } from 'react';
import { Mail, MapPin, Menu, MessageCircle, Phone, ShieldCheck, X } from 'lucide-react';
import type { WebsiteSettings } from '../types/models';
import { buildTelLink, buildWhatsAppLink, isValidImageSrc } from '../lib/utils';

export type ActiveRoute =
  | 'home'
  | 'activities'
  | 'chardham'
  | 'travel'
  | 'gallery'
  | 'track'
  | 'contact'
  | 'about'
  | 'privacy'
  | 'terms'
  | 'refund'
  | 'admin';

interface HeaderProps {
  settings: WebsiteSettings;
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onQuickBook: () => void;
}

export function SiteHeader({ settings, activeRoute, onNavigate, onQuickBook }: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: { label: string; route: ActiveRoute }[] = [
    { label: 'Activities', route: 'activities' },
    { label: 'Chardham', route: 'chardham' },
    { label: 'Travel', route: 'travel' },
    { label: 'Gallery', route: 'gallery' },
    { label: 'Track Booking', route: 'track' },
  ];

  const handleNav = (route: ActiveRoute) => {
    setMobileOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0B4F6C]"
        >
          {settings.logoUrl && isValidImageSrc(settings.logoUrl) ? (
            <img
              src={settings.logoUrl}
              alt={settings.businessName}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded object-cover shrink-0"
            />
          ) : null}
          <span className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            {settings.businessName}
          </span>
        </button>

        {/* Zone 2: 5 clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          {navItems.map((item) => (
            <button
              key={item.route}
              type="button"
              onClick={() => handleNav(item.route)}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                activeRoute === item.route
                  ? 'border-[#0B4F6C] text-slate-950'
                  : 'border-transparent hover:text-slate-950 hover:border-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single primary CTA + mobile menu toggle */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onQuickBook}
            className="hidden sm:inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Book Now
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.route}
              type="button"
              onClick={() => handleNav(item.route)}
              className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                activeRoute === item.route
                  ? 'bg-slate-100 text-[#0B4F6C]'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleNav('contact')}
            className="w-full text-left px-3 py-3 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Contact Us
          </button>
          <div className="pt-2 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onQuickBook();
              }}
              className="w-full px-4 py-3 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer"
            >
              Book Your Experience
            </button>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={buildTelLink(settings.callNumber)}
                className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium text-slate-800 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <Phone className="w-4 h-4 text-[#0B4F6C]" />
                Call Now
              </a>
              <a
                href={buildWhatsAppLink(settings.whatsappNumber)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937]"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

interface FloatingContactsProps {
  settings: WebsiteSettings;
}

export function FloatingContactActions({ settings }: FloatingContactsProps) {
  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2.5">
      <a
        href={buildTelLink(settings.callNumber)}
        aria-label={`Call Riddhi Siddhi Yatra Club at ${settings.callNumber}`}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#0B4F6C] text-white text-sm font-medium shadow-lg hover:bg-[#093E56] transition-transform hover:-translate-y-0.5 whitespace-nowrap"
      >
        <Phone className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">Call Now</span>
      </a>
      <a
        href={buildWhatsAppLink(settings.whatsappNumber)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Chat on WhatsApp with Riddhi Siddhi Yatra Club at ${settings.whatsappNumber}`}
        className="inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#146C43] text-white text-sm font-medium shadow-lg hover:bg-[#115937] transition-transform hover:-translate-y-0.5 whitespace-nowrap"
      >
        <MessageCircle className="w-5 h-5 shrink-0" />
        <span>WhatsApp Us</span>
      </a>
    </div>
  );
}

interface FooterProps {
  settings: WebsiteSettings;
  onNavigate: (route: ActiveRoute) => void;
}

export function SiteFooter({ settings, onNavigate }: FooterProps) {
  return (
    <footer className="bg-[#0B1C26] text-slate-300 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-12">
          {/* Brand & Address */}
          <div className="md:col-span-5 space-y-4">
            <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
              {settings.businessName}
            </h2>
            <p className="text-sm text-amber-300/90 font-medium">{settings.tagline}</p>
            <p className="text-sm text-slate-400 leading-relaxed max-w-md">
              Trusted Rishikesh adventure, Chardham pilgrimage, and travel desk near Laxman Jhula.
            </p>
            <div className="pt-2 space-y-2.5 text-sm text-slate-300">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-amber-400 shrink-0 mt-1" />
                <span>{settings.address}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                <a
                  href={buildWhatsAppLink(settings.whatsappNumber)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition-colors font-mono-tabular"
                >
                  WhatsApp: {settings.whatsappNumber}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-sky-400 shrink-0" />
                <a
                  href={buildTelLink(settings.callNumber)}
                  className="hover:text-white transition-colors font-mono-tabular"
                >
                  Call: {settings.callNumber}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <a
                  href={`mailto:${settings.email}`}
                  className="hover:text-white transition-colors break-all"
                >
                  {settings.email}
                </a>
              </div>
            </div>
          </div>

          {/* Explore Links */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="font-sans text-sm font-semibold text-white">Explore</h3>
            <ul className="space-y-2.5 text-sm">
              {[
                { label: 'Home', route: 'home' as ActiveRoute },
                { label: 'About Us', route: 'about' as ActiveRoute },
                { label: 'Adventure Activities', route: 'activities' as ActiveRoute },
                { label: 'Chardham Yatra', route: 'chardham' as ActiveRoute },
                { label: 'Travel Services', route: 'travel' as ActiveRoute },
                { label: 'Contact Us', route: 'contact' as ActiveRoute },
                { label: 'Track My Booking', route: 'track' as ActiveRoute },
              ].map((item) => (
                <li key={item.route}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.route)}
                    className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Policies & Support */}
          <div className="md:col-span-4 space-y-3">
            <h3 className="font-sans text-sm font-semibold text-white">Policies & Verification</h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('terms')}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  Terms & Conditions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('refund')}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  Cancellation & Refund Policy
                </button>
              </li>
              <li className="pt-3">
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Authorized Admin Portal
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <p>
            © {new Date().getFullYear()} {settings.businessName}. All rights reserved.
          </p>
          <p>Anand Dham Ashram, Near Paidal Marg, Laxman Jhula, Rishikesh, Uttarakhand.</p>
        </div>
      </div>
    </footer>
  );
}
