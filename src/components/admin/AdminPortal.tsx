import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  BedDouble,
  BellRing,
  Bike,
  Briefcase,
  CalendarCheck2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import {
  auth,
  AUTHORIZED_ADMIN_EMAILS,
  isAuthorizedAdminUser,
  signInAdminWithGoogle,
  signOutAdmin,
} from '../../lib/firebase';
import { fetchAdminBookingsAndPayments } from '../../lib/firestoreService';
import type {
  BookingRecord,
  BookingStatusLog,
  GalleryPhoto,
  HeroBanner,
  Offer,
  PaymentRecord,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from '../../types/models';
import { AdminBookingsView } from './AdminBookingsView';
import { AdminBikeRentalView } from './AdminBikeRentalView';
import { AdminRoomManagementView } from './AdminRoomManagementView';
import { AdminCatalogView } from './AdminCatalogView';
import { AdminSiteAndGalleryView } from './AdminSiteAndGalleryView';
import { AdminBannerManager } from './AdminBannerManager';
import { useToast } from '../Toast';

type AdminTab =
  | 'bookings'
  | 'rooms'
  | 'bike_rental'
  | 'banners'
  | 'services'
  | 'offers'
  | 'settings'
  | 'gallery'
  | 'reports';

interface AdminPortalProps {
  settings: WebsiteSettings;
  banners: HeroBanner[];
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  gallery: GalleryPhoto[];
  hasDbServices: boolean;
  onRefreshSite: () => Promise<void>;
  onRefreshRentals: () => Promise<void>;
  onRefreshRooms: () => Promise<void>;
  onExitAdmin: () => void;
}

export function AdminPortal({
  settings,
  banners,
  services,
  packages,
  offers,
  gallery,
  hasDbServices,
  onRefreshSite,
  onRefreshRentals,
  onRefreshRooms,
  onExitAdmin,
}: AdminPortalProps) {
  const { notify } = useToast();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTab>('bookings');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [bookingFilterNonce, setBookingFilterNonce] = useState<{ status: string; tick: number }>({
    status: 'all',
    tick: 0,
  });

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [logs, setLogs] = useState<BookingStatusLog[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [pendingBikeCount, setPendingBikeCount] = useState(0);
  const [pendingRoomCount, setPendingRoomCount] = useState(0);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const authorized = isAuthorizedAdminUser(user);

  const loadAdminData = useCallback(async () => {
    if (!authorized) return;
    setLoadingData(true);
    try {
      const res = await fetchAdminBookingsAndPayments();
      setBookings(res.bookings);
      setPayments(res.payments);
      setLogs(res.logs);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load admin records.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [authorized, notify]);

  useEffect(() => {
    if (authReady && authorized) {
      void loadAdminData();
    }
  }, [authReady, authorized, loadAdminData]);

  const pendingPaymentCount = useMemo(
    () => bookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length,
    [bookings]
  );

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInAdminWithGoogle();
      notify('Signed in as authorized Riddhi Siddhi Yatra Club administrator.', 'success');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutAdmin();
    setBookings([]);
    setPayments([]);
    setLogs([]);
    notify('Signed out of Admin Portal.', 'info');
  };

  const openPendingPayments = () => {
    setActiveTab('bookings');
    setBookingFilterNonce({ status: 'Payment Verification Pending', tick: Date.now() });
    setMobileDrawerOpen(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F8FC] flex items-center justify-center p-6">
        <div className="flex items-center gap-2 text-sm font-medium text-[#0B2545]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D99B16]" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071B33] via-[#0B2545] to-[#134074] flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 space-y-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#0B2545] flex items-center justify-center shadow-sm">
              <Lock className="w-5 h-5 text-[#F5B700]" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-[#0B2545]">Admin Control Panel</h1>
              <p className="text-xs text-slate-500">
                {settings.businessName} • {settings.ownerName || 'PREM SAGAR KUSHWAHA'}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            Protected by Firebase Google Authentication and strict server-side Firestore security rules. Only the two authorized club administrator emails may sign in.
          </p>

          {user && !authorized && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <div>
                <p className="font-bold">Unauthorized Account ({user.email})</p>
                <p className="mt-0.5">
                  Your account is not on the authorized administrator allowlist. Please sign out and sign in with an authorized account.
                </p>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="mt-2 underline font-bold cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            </div>
          )}

          {authError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#ffca2c] disabled:opacity-60 transition-colors cursor-pointer shadow-sm"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            Sign in with Authorized Google Account
          </button>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <p className="font-bold text-[#0B2545]">Authorized Admin Emails:</p>
            <p className="font-mono-tabular break-all">{AUTHORIZED_ADMIN_EMAILS.join(' • ')}</p>
          </div>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#0B2545] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Public Website
          </button>
        </div>
      </div>
    );
  }

  const navItems: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    {
      id: 'bookings',
      label: 'Dashboard & Bookings',
      icon: CalendarCheck2,
      badge: pendingPaymentCount > 0 ? pendingPaymentCount : undefined,
    },
    {
      id: 'rooms',
      label: 'Room Booking Manager',
      icon: BedDouble,
      badge: pendingRoomCount > 0 ? pendingRoomCount : undefined,
    },
    {
      id: 'bike_rental',
      label: 'Bike & Scooty Rental',
      icon: Bike,
      badge: pendingBikeCount > 0 ? pendingBikeCount : undefined,
    },
    { id: 'banners', label: 'Banner Manager', icon: Layers },
    { id: 'services', label: 'Services & Packages', icon: Briefcase },
    { id: 'offers', label: 'Offers & Discounts', icon: Tag },
    { id: 'settings', label: 'Website & UPI Settings', icon: Settings },
    { id: 'gallery', label: 'Gallery Manager', icon: ImageIcon },
    { id: 'reports', label: 'Reports & Audit Logs', icon: BarChart3 },
  ];

  const renderNavLinks = (onSelect?: () => void) => (
    <nav className="p-3 flex flex-col gap-1 flex-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveTab(item.id);
              onSelect?.();
            }}
            className={`flex items-center justify-between gap-2.5 min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
              active
                ? 'bg-[#F5B700] text-[#0B2545] shadow-xs'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            {item.badge !== undefined && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                  active ? 'bg-[#0B2545] text-[#F5B700]' : 'bg-[#F5B700] text-[#0B2545]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F4F8FC] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 bg-[#071B33] text-slate-200 shrink-0 flex-col border-r border-white/10">
        <div className="p-5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F5B700] text-[#0B2545] font-display font-extrabold text-sm flex items-center justify-center shrink-0">
              RS
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white truncate">
                {settings.businessName}
              </p>
              <p className="text-[11px] text-[#F5B700] truncate">
                {settings.ownerName || 'PREM SAGAR KUSHWAHA'}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 truncate">{user?.email}</p>
        </div>

        {renderNavLinks()}

        <div className="p-3 border-t border-white/10 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={onExitAdmin}
            className="flex items-center gap-2 min-h-[40px] px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 rounded-xl cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            View Public Website
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex items-center gap-2 min-h-[40px] px-3 py-2 text-xs font-semibold text-rose-300 hover:text-rose-200 hover:bg-white/10 rounded-xl cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#071B33]/70 backdrop-blur-xs flex"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-[#071B33] text-white h-full flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="font-display text-sm font-bold text-white">{settings.businessName}</p>
                <p className="text-[11px] text-[#F5B700] truncate">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavLinks(() => setMobileDrawerOpen(false))}
            <div className="p-3 border-t border-white/10 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={onExitAdmin}
                className="flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 rounded-xl cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> View Public Site
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-rose-300 hover:bg-white/10 rounded-xl cursor-pointer"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Admin Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden w-10 h-10 rounded-xl bg-[#0B2545] text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Admin Dashboard
              </p>
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0B2545] truncate">
                {navItems.find((i) => i.id === activeTab)?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {pendingPaymentCount > 0 && (
              <button
                type="button"
                onClick={openPendingPayments}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold hover:bg-amber-200 transition cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-700" />
                <span className="tabular-nums">{pendingPaymentCount}</span>
                <span className="hidden sm:inline">Pending Payments</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadAdminData();
                void onRefreshSite();
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-bold text-[#0B2545] border border-slate-200 bg-white rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* Payment Verification Alert Banner whenever new "I HAVE PAID" requests wait */}
          {pendingPaymentCount > 0 && (
            <div className="rounded-2xl bg-gradient-to-r from-amber-50 to-yellow-50 border border-amber-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-amber-950">
                    {pendingPaymentCount} Payment Verification Request
                    {pendingPaymentCount > 1 ? 's' : ''} Pending Manual Review
                  </p>
                  <p className="text-xs text-amber-900 mt-0.5">
                    Check your UPI / bank account statement before clicking Approve Payment or Reject Payment.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openPendingPayments}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-bold hover:bg-[#134074] shrink-0 cursor-pointer"
              >
                Review Pending Payments
              </button>
            </div>
          )}

          {(activeTab === 'bookings' || activeTab === 'reports') && (
            <AdminBookingsView
              mode={activeTab}
              bookings={bookings}
              payments={payments}
              logs={logs}
              services={services}
              settings={settings}
              adminEmail={user?.email || ''}
              loading={loadingData}
              filterPresetRequest={bookingFilterNonce}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'rooms' && (
            <AdminRoomManagementView
              adminEmail={user?.email || ''}
              settings={settings}
              onDataChanged={onRefreshRooms}
              onPendingCountChange={setPendingRoomCount}
            />
          )}

          {activeTab === 'bike_rental' && (
            <AdminBikeRentalView
              settings={settings}
              adminEmail={user?.email || ''}
              onRefreshPublicRentals={onRefreshRentals}
              onPendingCountChange={setPendingBikeCount}
            />
          )}

          {activeTab === 'banners' && (
            <AdminBannerManager
              banners={banners}
              services={services}
              settings={settings}
              onRefresh={onRefreshSite}
            />
          )}

          {(activeTab === 'services' || activeTab === 'offers') && (
            <AdminCatalogView
              mode={activeTab}
              services={services}
              packages={packages}
              offers={offers}
              hasDbServices={hasDbServices}
              onRefreshSite={onRefreshSite}
            />
          )}

          {(activeTab === 'settings' || activeTab === 'gallery') && (
            <AdminSiteAndGalleryView
              mode={activeTab}
              settings={settings}
              gallery={gallery}
              onRefreshSite={onRefreshSite}
            />
          )}
        </main>
      </div>
    </div>
  );
}
