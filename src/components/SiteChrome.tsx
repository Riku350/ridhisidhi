import React, { useState } from 'react';
import {
  BedDouble,
  Bike,
  CalendarCheck,
  Compass,
  Home,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  ShieldCheck,
  TicketCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { WebsiteSettings } from '../types/models';
import { buildTelLink, buildWhatsAppLink, isValidImageSrc } from '../lib/utils';
import { useCustomerAuth } from '../lib/customerAuth';

export type ActiveRoute =
  | 'home'
  | 'explore'
  | 'rooms'
  | 'bike-rental'
  | 'activities'
  | 'chardham'
  | 'travel'
  | 'gallery'
  | 'track'
  | 'login'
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
  const { isCustomerSignedIn, verifiedMobile10, signOutCustomer } = useCustomerAuth();

  const navItems: { label: string; route: ActiveRoute; highlight?: 'rooms' | 'bike' }[] = [
    { label: 'Home', route: 'home' },
    { label: 'Explore', route: 'explore' },
    { label: 'Room Booking', route: 'rooms', highlight: 'rooms' },
    { label: 'Bike Rental', route: 'bike-rental', highlight: 'bike' },
    { label: 'My Booking', route: 'track' },
    { label: 'Contact', route: 'contact' },
  ];

  const handleNav = (route: ActiveRoute) => {
    setMobileOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#0B2545] text-white border-b border-white/10 shadow-sm">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 flex items-center justify-between gap-3">
        {/* Zone 1: Brand Emblem & Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="flex items-center gap-2 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B700]"
        >
          {settings.logoUrl && isValidImageSrc(settings.logoUrl) ? (
            <img
              src={settings.logoUrl}
              alt={settings.businessName}
              width={32}
              height={32}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg object-cover bg-white p-0.5 shrink-0"
            />
          ) : (
            <span className="h-8 w-8 rounded-lg bg-[#F5B700] text-[#0B2545] font-display font-extrabold text-xs flex items-center justify-center shrink-0">
              RS
            </span>
          )}
          <span className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate max-w-[175px] sm:max-w-none">
            {settings.businessName}
          </span>
        </button>

        {/* Zone 2: Clean Desktop Navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-4 text-sm font-medium text-slate-200"
        >
          {navItems.map((item) => {
            const isActive = activeRoute === item.route;
            if (item.highlight) {
              const Icon = item.highlight === 'rooms' ? BedDouble : Bike;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleNav(item.route)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3 py-1.5 rounded-xl border transition-colors cursor-pointer font-bold ${
                    isActive
                      ? 'bg-[#F5B700] text-[#0B2545] border-[#F5B700]'
                      : 'bg-white/10 text-[#F5B700] border-[#F5B700]/40 hover:bg-[#F5B700] hover:text-[#0B2545]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            }
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`whitespace-nowrap shrink-0 py-1.5 border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[#F5B700] text-[#F5B700] font-semibold'
                    : 'border-transparent hover:text-white hover:border-white/30'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Login / Account + Golden Book CTA + Mobile Menu Button */}
        <div className="flex items-center gap-2 shrink-0">
          {isCustomerSignedIn ? (
            <button
              type="button"
              onClick={() => handleNav('track')}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-bold text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 rounded-xl hover:bg-emerald-500/25 whitespace-nowrap shrink-0 cursor-pointer"
              title="Open My Bookings"
            >
              <UserCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="font-mono-tabular">+91 {verifiedMobile10.slice(0, 5)}…</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('login')}
              className={`hidden sm:inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-bold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeRoute === 'login'
                  ? 'bg-white text-[#0B2545] border-white'
                  : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
              }`}
            >
              <LogIn className="w-3.5 h-3.5 text-[#F5B700] shrink-0" />
              <span>Login / Sign Up</span>
            </button>
          )}

          <button
            type="button"
            onClick={onQuickBook}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 md:px-5 py-2 text-xs md:text-sm font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#ffca2c] active:scale-[0.98] transition-transform whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CalendarCheck className="w-4 h-4 hidden sm:inline" />
            <span>Book Now</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Slide-Down Menu */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-white/10 bg-[#081D38] px-4 py-4 space-y-2.5">
          {isCustomerSignedIn ? (
            <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/30">
              <button
                type="button"
                onClick={() => handleNav('track')}
                className="flex items-center gap-2 text-left cursor-pointer"
              >
                <UserCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-emerald-200 font-bold">
                    Logged In • My Bookings
                  </span>
                  <span className="font-mono-tabular text-xs font-bold text-white">
                    +91 {verifiedMobile10}
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  void signOutCustomer();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/20 text-rose-100 text-xs font-bold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('login')}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Login / Sign Up with Mobile OTP
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'Room Booking', route: 'rooms' as ActiveRoute },
              { label: 'Bike & Scooty', route: 'bike-rental' as ActiveRoute },
              { label: 'All Services', route: 'explore' as ActiveRoute },
              { label: 'Bungee & Rafting', route: 'activities' as ActiveRoute },
              { label: 'Chardham Yatra', route: 'chardham' as ActiveRoute },
              { label: 'Travel & Tickets', route: 'travel' as ActiveRoute },
              { label: 'Photo Gallery', route: 'gallery' as ActiveRoute },
              { label: 'My Booking', route: 'track' as ActiveRoute },
              { label: 'About Us', route: 'about' as ActiveRoute },
              { label: 'Contact', route: 'contact' as ActiveRoute },
            ].map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  activeRoute === item.route
                    ? 'bg-[#F5B700] text-[#0B2545]'
                    : 'bg-white/5 text-slate-100 hover:bg-white/10'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="pt-1 grid grid-cols-2 gap-2">
            <a
              href={buildTelLink(settings.callNumber)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-bold text-white bg-white/10 rounded-xl hover:bg-white/15"
            >
              <Phone className="w-4 h-4 text-[#F5B700]" />
              Call
            </a>
            <a
              href={buildWhatsAppLink(settings.whatsappNumber)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-bold text-white bg-[#25D366] rounded-xl hover:bg-[#1ebe5d]"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp
            </a>
          </div>
        </div>
      )}
    </header>
  );
}

interface MobileBottomNavProps {
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
}

export function MobileBottomNav({ activeRoute, onNavigate }: MobileBottomNavProps) {
  const tabs: {
    id: string;
    label: string;
    route: ActiveRoute;
    icon: React.ComponentType<{ className?: string }>;
    matchRoutes: ActiveRoute[];
  }[] = [
    { id: 'home', label: 'Home', route: 'home', icon: Home, matchRoutes: ['home'] },
    {
      id: 'explore',
      label: 'Explore',
      route: 'explore',
      icon: Compass,
      matchRoutes: ['explore', 'activities', 'chardham', 'travel', 'bike-rental'],
    },
    { id: 'rooms', label: 'Rooms', route: 'rooms', icon: BedDouble, matchRoutes: ['rooms'] },
    { id: 'track', label: 'My Booking', route: 'track', icon: TicketCheck, matchRoutes: ['track', 'login'] },
    {
      id: 'contact',
      label: 'Contact',
      route: 'contact',
      icon: Phone,
      matchRoutes: ['contact', 'about', 'gallery'],
    },
  ];

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-[0_-2px_12px_rgba(11,37,69,0.08)]"
    >
      <div className="grid grid-cols-5 h-[58px] max-w-lg mx-auto px-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.matchRoutes.includes(activeRoute);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(tab.route)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg my-1 transition-colors cursor-pointer ${
                active ? 'text-[#0B2545]' : 'text-slate-500 hover:text-[#0B2545]'
              }`}
            >
              <span
                className={`w-9 h-6 rounded-full flex items-center justify-center transition-colors ${
                  active ? 'bg-[#0B2545] text-[#F5B700]' : 'bg-transparent'
                }`}
              >
                <Icon className="w-4 h-4" />
              </span>
              <span className={`text-[10px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

interface FloatingContactsProps {
  settings: WebsiteSettings;
}

export function FloatingContactActions({ settings }: FloatingContactsProps) {
  return (
    <div className="fixed bottom-[70px] right-3 md:bottom-5 md:right-5 z-30 flex flex-col items-end gap-2">
      <a
        href={buildTelLink(settings.callNumber)}
        aria-label={`Call ${settings.businessName} at ${settings.callNumber}`}
        className="inline-flex items-center gap-2 min-h-[44px] px-3.5 md:px-4 py-2 rounded-full bg-[#0B2545] text-white text-xs md:text-sm font-bold shadow-md border border-[#F5B700]/40 hover:bg-[#134074] active:scale-[0.98] transition-transform whitespace-nowrap"
      >
        <Phone className="w-4 h-4 text-[#F5B700] shrink-0" />
        <span className="hidden sm:inline">Call</span>
      </a>
      <a
        href={buildWhatsAppLink(settings.whatsappNumber)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`WhatsApp ${settings.businessName} at ${settings.whatsappNumber}`}
        className="inline-flex items-center gap-2 min-h-[44px] px-3.5 md:px-4 py-2 rounded-full bg-[#25D366] text-white text-xs md:text-sm font-bold shadow-md hover:bg-[#1ebe5d] active:scale-[0.98] transition-transform whitespace-nowrap"
      >
        <MessageCircle className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>
    </div>
  );
}

interface FooterProps {
  settings: WebsiteSettings;
  onNavigate: (route: ActiveRoute) => void;
}

export function SiteFooter({ settings, onNavigate }: FooterProps) {
  const ownerName = settings.ownerName?.trim() || 'PREM SAGAR KUSHWAHA';

  return (
    <footer className="bg-[#071B33] text-slate-300 border-t-4 border-[#F5B700] pb-18 md:pb-0">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          {/* Brand & Contact */}
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="h-8 w-8 rounded-lg bg-[#F5B700] text-[#0B2545] font-display font-extrabold text-xs flex items-center justify-center shrink-0">
                RS
              </span>
              <h2 className="font-display text-lg font-bold text-white tracking-tight">
                {settings.businessName}
              </h2>
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200">
              <UserCheck className="w-3.5 h-3.5 text-[#F5B700] shrink-0" />
              <span>
                Owner: <strong className="text-white">{ownerName}</strong>
              </span>
            </div>

            <div className="space-y-1.5 text-xs sm:text-sm text-slate-300">
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#F5B700] shrink-0 mt-0.5" />
                <span>{settings.address}</span>
              </p>
              <p className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                <a
                  href={buildWhatsAppLink(settings.whatsappNumber)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white font-mono-tabular"
                >
                  WhatsApp: +91 {settings.whatsappNumber}
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-sky-400 shrink-0" />
                <a href={buildTelLink(settings.callNumber)} className="hover:text-white font-mono-tabular">
                  Call: +91 {settings.callNumber}
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#F5B700] shrink-0" />
                <a href={`mailto:${settings.email}`} className="hover:text-white break-all">
                  {settings.email}
                </a>
              </p>
            </div>
          </div>

          {/* Quick Links */}
          <div className="md:col-span-4 space-y-2.5">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#F5B700]">
              Quick Links
            </h3>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:text-sm">
              {[
                { label: 'Home', route: 'home' as ActiveRoute },
                { label: 'Explore All', route: 'explore' as ActiveRoute },
                { label: 'Room Booking', route: 'rooms' as ActiveRoute },
                { label: 'Bike Rental', route: 'bike-rental' as ActiveRoute },
                { label: 'Adventures', route: 'activities' as ActiveRoute },
                { label: 'Chardham Yatra', route: 'chardham' as ActiveRoute },
                { label: 'Travel Tickets', route: 'travel' as ActiveRoute },
                { label: 'Photo Gallery', route: 'gallery' as ActiveRoute },
                { label: 'My Booking', route: 'track' as ActiveRoute },
                { label: 'Contact', route: 'contact' as ActiveRoute },
              ].map((item) => (
                <li key={item.route}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.route)}
                    className="text-slate-300 hover:text-[#F5B700] transition-colors cursor-pointer"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Policies & Admin */}
          <div className="md:col-span-3 space-y-2.5">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#F5B700]">
              Policies &amp; Admin
            </h3>
            <ul className="space-y-2 text-xs sm:text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('terms')}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('refund')}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  Refund Policy
                </button>
              </li>
              <li className="pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 hover:text-[#F5B700] transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#F5B700]" />
                  Admin Portal
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 pt-5 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-400">
          <p>
            © {new Date().getFullYear()} {settings.businessName} • {ownerName}
          </p>
          <p>Laxman Jhula, Rishikesh, Uttarakhand</p>
        </div>
      </div>
    </footer>
  );
}
