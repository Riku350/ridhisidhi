import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  Briefcase,
  CalendarCheck2,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tag,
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
  Offer,
  PaymentRecord,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from '../../types/models';
import { AdminBookingsView } from './AdminBookingsView';
import { AdminCatalogView } from './AdminCatalogView';
import { AdminSiteAndGalleryView } from './AdminSiteAndGalleryView';
import { useToast } from '../Toast';

type AdminTab = 'bookings' | 'services' | 'offers' | 'settings' | 'gallery' | 'reports';

interface AdminPortalProps {
  settings: WebsiteSettings;
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  gallery: GalleryPhoto[];
  hasDbServices: boolean;
  onRefreshSite: () => Promise<void>;
  onExitAdmin: () => void;
}

export function AdminPortal({
  settings,
  services,
  packages,
  offers,
  gallery,
  hasDbServices,
  onRefreshSite,
  onExitAdmin,
}: AdminPortalProps) {
  const { notify } = useToast();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTab>('bookings');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [logs, setLogs] = useState<BookingStatusLog[]>([]);
  const [loadingData, setLoadingData] = useState(false);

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

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C]" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#0B4F6C]/10 flex items-center justify-center">
              <Lock className="w-5 h-5 text-[#0B4F6C]" />
            </div>
            <div>
              <h1 className="font-display text-xl font-semibold text-slate-900">Admin Control Panel</h1>
              <p className="text-xs text-slate-500">{settings.businessName}</p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            This portal is protected by Firebase Google Authentication and server-enforced Firestore security rules. Only the two authorized club administrator emails may sign in.
          </p>

          {user && !authorized && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-900">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
              <div>
                <p className="font-semibold">Unauthorized Account ({user.email})</p>
                <p className="mt-0.5">
                  Your account is not on the authorized administrator allowlist. Please sign out and sign in with an authorized account.
                </p>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="mt-2 underline font-medium cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            </div>
          )}

          {authError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            Sign in with Authorized Google Account
          </button>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <p className="font-medium text-slate-700">Authorized Accounts:</p>
            <p className="font-mono-tabular">{AUTHORIZED_ADMIN_EMAILS.join(' · ')}</p>
          </div>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Public Website
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'bookings', label: 'Dashboard & Bookings', icon: CalendarCheck2 },
    { id: 'services', label: 'Services & Packages', icon: Briefcase },
    { id: 'offers', label: 'Offers & Discounts', icon: Tag },
    { id: 'settings', label: 'Website & UPI Settings', icon: Settings },
    { id: 'gallery', label: 'Gallery Manager', icon: ImageIcon },
    { id: 'reports', label: 'Reports & Audit Logs', icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Admin Sidebar */}
      <aside className="lg:w-64 bg-[#0B1C26] text-slate-200 shrink-0 flex flex-col">
        <div className="p-5 border-b border-slate-800">
          <p className="font-display text-base font-semibold text-white">{settings.businessName}</p>
          <p className="text-xs text-slate-400 mt-0.5 truncate">{user?.email}</p>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0B4F6C] text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 flex lg:flex-col gap-2">
          <button
            type="button"
            onClick={onExitAdmin}
            className="flex items-center justify-center lg:justify-start gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/5 rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            View Public Site
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex items-center justify-center lg:justify-start gap-2 px-3 py-2 text-xs font-medium text-red-300 hover:text-red-200 hover:bg-white/5 rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Admin Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
          <div className="text-sm text-slate-500">
            Admin Portal /{' '}
            <strong className="text-slate-900">
              {navItems.find((i) => i.id === activeTab)?.label}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadAdminData();
              void onRefreshSite();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </header>

        <main className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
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
              onRefresh={loadAdminData}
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
