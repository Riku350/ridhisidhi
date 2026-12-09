import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BedDouble,
  BellRing,
  Bike,
  Briefcase,
  CalendarCheck2,
  CheckCircle2,
  Film,
  FolderLock,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Mountain,
  Plane,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  AUTHORIZED_ADMIN_EMAILS,
  isAuthorizedAdminUser,
  signInAdminWithGoogle,
  signOutAdmin,
} from '../../lib/firebase';
import {
  fetchAdminBookingsAndPayments,
  fetchAdminHeroVideos,
} from '../../lib/firestoreService';
import {
  computeRoomAvailabilityForRange,
  fetchAdminRoomData,
} from '../../lib/roomService';
import { fetchAdminBikeRentalData } from '../../lib/bikeRentalService';
import type {
  BookingRecord,
  BookingStatusLog,
  GalleryPhoto,
  HeroBanner,
  HeroVideo,
  Offer,
  PaymentRecord,
  RentalBookingRecord,
  RoomBookingRecord,
  RoomDateAllocation,
  RoomItem,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from '../../types/models';
import { formatINR, todayIsoDate } from '../../lib/utils';
import { useToast } from '../Toast';

// Lazy-load every admin section so only the opened tab's bundle loads
const AdminBookingsView = lazy(() =>
  import('./AdminBookingsView').then((m) => ({ default: m.AdminBookingsView }))
);
const AdminBikeRentalView = lazy(() =>
  import('./AdminBikeRentalView').then((m) => ({ default: m.AdminBikeRentalView }))
);
const AdminRoomManagementView = lazy(() =>
  import('./AdminRoomManagementView').then((m) => ({ default: m.AdminRoomManagementView }))
);
const AdminCatalogView = lazy(() =>
  import('./AdminCatalogView').then((m) => ({ default: m.AdminCatalogView }))
);
const AdminSiteAndGalleryView = lazy(() =>
  import('./AdminSiteAndGalleryView').then((m) => ({ default: m.AdminSiteAndGalleryView }))
);
const AdminBannerManager = lazy(() =>
  import('./AdminBannerManager').then((m) => ({ default: m.AdminBannerManager }))
);
const AdminVideoManager = lazy(() =>
  import('./AdminVideoManager').then((m) => ({ default: m.AdminVideoManager }))
);
const AdminCustomerDocumentsView = lazy(() =>
  import('./AdminCustomerDocumentsView').then((m) => ({ default: m.AdminCustomerDocumentsView }))
);
const AdminPaymentVerificationView = lazy(() =>
  import('./AdminPaymentVerificationView').then((m) => ({
    default: m.AdminPaymentVerificationView,
  }))
);
const AdminBungeeManagementView = lazy(() =>
  import('./AdminBungeeManagementView').then((m) => ({ default: m.AdminBungeeManagementView }))
);

function isBungeeBookingLite(b: BookingRecord): boolean {
  const id = (b.serviceId || '').toLowerCase();
  const name = (b.serviceName || '').toLowerCase();
  return id.includes('bungee') || /bungee|valley rope|flying fox/i.test(name);
}

function AdminTabFallback() {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-sm text-slate-600">
      <Loader2 className="w-4 h-4 animate-spin text-[#D99B16]" />
      <span>Loading section...</span>
    </div>
  );
}

type AdminTab =
  | 'dashboard'
  | 'bookings'
  | 'payments'
  | 'services'
  | 'bungee'
  | 'bike_rental'
  | 'rooms'
  | 'travel_requests'
  | 'banners'
  | 'videos'
  | 'gallery'
  | 'documents'
  | 'reports'
  | 'settings';

interface AdminPortalProps {
  settings: WebsiteSettings;
  banners: HeroBanner[];
  heroVideos: HeroVideo[];
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  gallery: GalleryPhoto[];
  hasDbServices: boolean;
  onRefreshSite: () => Promise<void>;
  onRefreshRentals: () => Promise<void>;
  onRefreshRooms: () => Promise<void>;
  onRefreshBungee: () => Promise<void>;
  onExitAdmin: () => void;
}

export function AdminPortal({
  settings,
  banners,
  heroVideos,
  services,
  packages,
  offers,
  gallery,
  hasDbServices,
  onRefreshSite,
  onRefreshRentals,
  onRefreshRooms,
  onRefreshBungee,
  onExitAdmin,
}: AdminPortalProps) {
  const { notify } = useToast();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [catalogSubTab, setCatalogSubTab] = useState<'services' | 'offers'>('services');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [bookingFilterNonce] = useState<{ status: string; tick: number }>({
    status: 'all',
    tick: 0,
  });

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [logs, setLogs] = useState<BookingStatusLog[]>([]);
  const [adminRooms, setAdminRooms] = useState<RoomItem[]>([]);
  const [adminRoomAllocations, setAdminRoomAllocations] = useState<RoomDateAllocation[]>([]);
  const [roomBookings, setRoomBookings] = useState<RoomBookingRecord[]>([]);
  const [rentalBookings, setRentalBookings] = useState<RentalBookingRecord[]>([]);
  const [adminHeroVideos, setAdminHeroVideos] = useState<HeroVideo[]>(heroVideos);
  const [loadingData, setLoadingData] = useState(false);

  const loadedRef = useRef({
    bookings: false,
    paymentsDivisions: false,
    videos: false,
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const authorized = isAuthorizedAdminUser(user);

  const loadBookingsCore = useCallback(
    async (force = false) => {
      if (!authorized || (!force && loadedRef.current.bookings)) return;
      setLoadingData(true);
      try {
        const serviceRes = await fetchAdminBookingsAndPayments();
        setBookings(serviceRes.bookings);
        setPayments(serviceRes.payments);
        setLogs(serviceRes.logs);
        loadedRef.current.bookings = true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to load bookings.', 'error');
      } finally {
        setLoadingData(false);
      }
    },
    [authorized, notify]
  );

  const loadRoomAndBikeBookings = useCallback(
    async (force = false) => {
      if (!authorized || (!force && loadedRef.current.paymentsDivisions)) return;
      setLoadingData(true);
      try {
        const [roomRes, bikeRes] = await Promise.all([
          fetchAdminRoomData().catch(() => ({ rooms: [], bookings: [], allocations: [] })),
          fetchAdminBikeRentalData().catch(() => ({
            vehicles: [],
            privateMap: {},
            bookings: [],
            dateLocks: [],
          })),
        ]);
        setAdminRooms(roomRes.rooms);
        setAdminRoomAllocations(roomRes.allocations);
        setRoomBookings(roomRes.bookings);
        setRentalBookings(bikeRes.bookings);
        loadedRef.current.paymentsDivisions = true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to load division bookings.', 'error');
      } finally {
        setLoadingData(false);
      }
    },
    [authorized, notify]
  );

  const loadAdminVideos = useCallback(
    async (force = false) => {
      if (!authorized || (!force && loadedRef.current.videos)) return;
      try {
        const videoRes = await fetchAdminHeroVideos().catch(() => heroVideos);
        setAdminHeroVideos(videoRes);
        loadedRef.current.videos = true;
      } catch {
        // Fallback to public heroVideos
      }
    },
    [authorized, heroVideos]
  );

  // On-demand tab-scoped Firestore loading (never loads all collections upfront!)
  useEffect(() => {
    if (!authReady || !authorized) return;

    if (
      activeTab === 'dashboard' ||
      activeTab === 'bookings' ||
      activeTab === 'bungee' ||
      activeTab === 'travel_requests' ||
      activeTab === 'reports' ||
      activeTab === 'payments'
    ) {
      void loadBookingsCore();
    }

    if (activeTab === 'dashboard' || activeTab === 'payments') {
      void loadRoomAndBikeBookings();
    }

    if (activeTab === 'videos') {
      void loadAdminVideos();
    }
  }, [authReady, authorized, activeTab, loadBookingsCore, loadRoomAndBikeBookings, loadAdminVideos]);

  const refreshActiveTabData = useCallback(async () => {
    if (!authorized) return;
    const tasks: Promise<unknown>[] = [loadBookingsCore(true)];
    if (activeTab === 'payments' || loadedRef.current.paymentsDivisions) {
      tasks.push(loadRoomAndBikeBookings(true));
    }
    if (activeTab === 'videos' || loadedRef.current.videos) {
      tasks.push(loadAdminVideos(true));
    }
    await Promise.all(tasks);
  }, [authorized, activeTab, loadBookingsCore, loadRoomAndBikeBookings, loadAdminVideos]);

  const pendingServicePayments = useMemo(
    () => bookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length,
    [bookings]
  );
  const pendingRoomPayments = useMemo(
    () => roomBookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length,
    [roomBookings]
  );
  const pendingBikePayments = useMemo(
    () => rentalBookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length,
    [rentalBookings]
  );
  const pendingBungeePayments = useMemo(
    () =>
      bookings.filter(
        (b) => isBungeeBookingLite(b) && b.paymentStatus === 'Payment Verification Pending'
      ).length,
    [bookings]
  );
  const totalPendingPayments = pendingServicePayments + pendingRoomPayments + pendingBikePayments;

  const travelRequestsCount = useMemo(
    () =>
      bookings.filter((b) =>
        ['train-ticket', 'flight-ticket', 'bus-ticket', 'local-guide', 'local-travel'].includes(
          b.serviceId
        )
      ).length,
    [bookings]
  );

  const verifiedRevenueTotal = useMemo(() => {
    const svc = bookings
      .filter((b) => b.paymentStatus === 'Payment Verified')
      .reduce((sum, b) => sum + (b.payableNowAmount || 0), 0);
    const rms = roomBookings
      .filter((b) => b.paymentStatus === 'Payment Verified')
      .reduce((sum, b) => sum + (b.payableNowAmount || 0), 0);
    const bikes = rentalBookings
      .filter((b) => b.paymentStatus === 'Payment Verified')
      .reduce((sum, b) => sum + (b.advancePayment > 0 ? b.advancePayment : b.rentalCharges || 0), 0);
    return svc + rms + bikes;
  }, [bookings, roomBookings, rentalBookings]);

  const ownerDashboardMetrics = useMemo(() => {
    const today = todayIsoDate();
    const dTomorrow = new Date(`${today}T00:00:00Z`);
    dTomorrow.setUTCDate(dTomorrow.getUTCDate() + 1);
    const tomorrow = dTomorrow.toISOString().slice(0, 10);

    const activeRooms = adminRooms.filter((r) => r.active);
    const totalRoomsCount = activeRooms.reduce((sum, r) => sum + Math.max(0, r.totalRooms || 0), 0);
    const availableRoomsToday = activeRooms.reduce((sum, r) => {
      const res = computeRoomAvailabilityForRange(r, adminRoomAllocations, today, tomorrow, 1);
      return sum + res.availableRooms;
    }, 0);
    const bookedRoomsToday = activeRooms.reduce((sum, r) => {
      const units = new Set(
        adminRoomAllocations
          .filter(
            (a) => a.roomId === r.id && a.date === today && a.source === 'booking' && a.unitNumber >= 1
          )
          .map((a) => a.unitNumber)
      );
      return sum + units.size;
    }, 0);

    const pendingRequests =
      bookings.filter((b) =>
        ['Booking Submitted', 'Payment Verification Pending'].includes(b.bookingStatus)
      ).length +
      roomBookings.filter((b) =>
        ['Booking Submitted', 'Payment Verification Pending'].includes(b.bookingStatus)
      ).length +
      rentalBookings.filter((b) =>
        [
          'Booking Request Submitted',
          'Admin Verification Pending',
          'Documents Verification',
          'Payment Pending',
        ].includes(b.bookingStatus)
      ).length;

    const confirmedBookings =
      bookings.filter((b) =>
        ['Booking Confirmed', 'Service Scheduled', 'Service Completed'].includes(b.bookingStatus)
      ).length +
      roomBookings.filter((b) =>
        ['Booking Confirmed', 'Checked In', 'Checked Out'].includes(b.bookingStatus)
      ).length +
      rentalBookings.filter((b) =>
        ['Booking Confirmed', 'Vehicle Handed Over', 'Vehicle Returned', 'Booking Completed'].includes(
          b.bookingStatus
        )
      ).length;

    const todaysCheckIns = roomBookings.filter(
      (b) =>
        b.checkInDate === today &&
        b.bookingStatus !== 'Booking Cancelled' &&
        b.bookingStatus !== 'Booking Rejected'
    ).length;

    const todaysCheckOuts = roomBookings.filter(
      (b) =>
        b.checkOutDate === today &&
        b.bookingStatus !== 'Booking Cancelled' &&
        b.bookingStatus !== 'Booking Rejected'
    ).length;

    const totalBookingAmount =
      bookings
        .filter((b) => b.bookingStatus !== 'Booking Cancelled' && b.bookingStatus !== 'Booking Rejected')
        .reduce((sum, b) => sum + (b.totalAmount || 0), 0) +
      roomBookings
        .filter((b) => b.bookingStatus !== 'Booking Cancelled' && b.bookingStatus !== 'Booking Rejected')
        .reduce((sum, b) => sum + (b.totalAmount || 0), 0) +
      rentalBookings
        .filter((b) => b.bookingStatus !== 'Booking Cancelled' && b.bookingStatus !== 'Booking Rejected')
        .reduce((sum, b) => sum + (b.rentalCharges || 0), 0);

    return {
      totalRoomsCount,
      availableRoomsToday,
      bookedRoomsToday,
      pendingRequests,
      confirmedBookings,
      todaysCheckIns,
      todaysCheckOuts,
      totalBookingAmount,
    };
  }, [adminRooms, adminRoomAllocations, bookings, roomBookings, rentalBookings]);

  const activeVideosCount = useMemo(
    () => adminHeroVideos.filter((v) => v.active && Boolean(v.videoUrl)).length,
    [adminHeroVideos]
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
    setAdminRooms([]);
    setAdminRoomAllocations([]);
    setRoomBookings([]);
    setRentalBookings([]);
    loadedRef.current = { bookings: false, paymentsDivisions: false, videos: false };
    notify('Signed out of Admin Portal.', 'info');
  };

  const openPaymentVerificationQueue = () => {
    setActiveTab('payments');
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
            Protected by Firebase Google Authentication and strict Firestore security rules. Only authorized club administrator emails may sign in.
          </p>

          {user && !authorized && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <div>
                <p className="font-bold">
                  {user.phoneNumber
                    ? `Customer Mobile Account (${user.phoneNumber})`
                    : `Unauthorized Account (${user.email || 'Unknown'})`}
                </p>
                <p className="mt-0.5">
                  {user.phoneNumber
                    ? 'Customer mobile OTP accounts cannot access the Admin Portal. Sign in with an authorized administrator Google account below.'
                    : 'Your account is not on the authorized administrator allowlist. Please sign out and sign in with an authorized account.'}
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
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    {
      id: 'bookings',
      label: 'Bookings',
      icon: CalendarCheck2,
      badge: pendingServicePayments > 0 ? pendingServicePayments : undefined,
    },
    {
      id: 'payments',
      label: 'Payment Verification',
      icon: Wallet,
      badge: totalPendingPayments > 0 ? totalPendingPayments : undefined,
    },
    { id: 'services', label: 'Adventure Services', icon: Briefcase },
    {
      id: 'bungee',
      label: 'Bungee Jumping',
      icon: Mountain,
      badge: pendingBungeePayments > 0 ? pendingBungeePayments : undefined,
    },
    {
      id: 'bike_rental',
      label: 'Bike & Scooty Rental',
      icon: Bike,
      badge: pendingBikePayments > 0 ? pendingBikePayments : undefined,
    },
    {
      id: 'rooms',
      label: 'Room Management',
      icon: BedDouble,
      badge: pendingRoomPayments > 0 ? pendingRoomPayments : undefined,
    },
    {
      id: 'travel_requests',
      label: 'Travel Requests',
      icon: Plane,
      badge: travelRequestsCount > 0 ? travelRequestsCount : undefined,
    },
    { id: 'banners', label: 'Banner Management', icon: Layers },
    {
      id: 'videos',
      label: 'Video Management',
      icon: Film,
      badge: activeVideosCount > 0 ? activeVideosCount : undefined,
    },
    { id: 'gallery', label: 'Gallery Management', icon: ImageIcon },
    { id: 'documents', label: 'Customer Documents', icon: FolderLock },
    { id: 'reports', label: 'PDF Reports', icon: BarChart3 },
    { id: 'settings', label: 'Website Settings', icon: Settings },
  ];

  const renderNavLinks = (onSelect?: () => void) => (
    <nav className="p-3 flex flex-col gap-1 flex-1 overflow-y-auto">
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
            className={`flex items-center justify-between gap-2.5 min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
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
      <aside className="hidden lg:flex lg:w-68 bg-[#071B33] text-slate-200 shrink-0 flex-col border-r border-white/10 lg:sticky lg:top-0 lg:h-screen">
        <div className="p-5 border-b border-white/10 shrink-0">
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

        <div className="p-3 border-t border-white/10 flex flex-col gap-1.5 shrink-0">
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
            <div className="p-4 border-b border-white/10 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white truncate">
                  {settings.businessName}
                </p>
                <p className="text-[11px] text-[#F5B700] truncate">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavLinks(() => setMobileDrawerOpen(false))}
            <div className="p-3 border-t border-white/10 flex flex-col gap-1.5 shrink-0">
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
                Admin Control Center
              </p>
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0B2545] truncate">
                {navItems.find((i) => i.id === activeTab)?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {totalPendingPayments > 0 && (
              <button
                type="button"
                onClick={openPaymentVerificationQueue}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold hover:bg-amber-200 transition cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-700" />
                <span className="tabular-nums">{totalPendingPayments}</span>
                <span className="hidden sm:inline">Pending Payments</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void refreshActiveTabData();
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
          {totalPendingPayments > 0 && activeTab !== 'payments' && (
            <div className="rounded-2xl bg-gradient-to-r from-amber-50 to-yellow-50 border border-amber-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-amber-950">
                    {totalPendingPayments} UPI Payment Verification Request
                    {totalPendingPayments > 1 ? 's' : ''} Pending Review
                  </p>
                  <p className="text-xs text-amber-900 mt-0.5">
                    Verify bank credit before approving.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openPaymentVerificationQueue}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-bold hover:bg-[#134074] shrink-0 cursor-pointer"
              >
                Open Verification Queue
              </button>
            </div>
          )}

          {/* 1. OWNER DASHBOARD (8 LIVE FIRESTORE KPIs) */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('rooms')}
                  className="text-left bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs hover:border-[#0B2545] transition cursor-pointer"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Total Rooms
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#0B2545] mt-1.5">
                    {ownerDashboardMetrics.totalRoomsCount}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {adminRooms.length} room categor{adminRooms.length === 1 ? 'y' : 'ies'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('rooms')}
                  className="text-left bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 shadow-2xs hover:border-emerald-500 transition cursor-pointer"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Available Rooms
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-emerald-900 mt-1.5">
                    {ownerDashboardMetrics.availableRoomsToday}
                  </p>
                  <p className="text-[11px] text-emerald-700 mt-1">Live free rooms today</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('rooms')}
                  className="text-left bg-white rounded-2xl border border-blue-200 p-4 sm:p-5 shadow-2xs hover:border-[#0B2545] transition cursor-pointer"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                    Booked Rooms
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#0B2545] mt-1.5">
                    {ownerDashboardMetrics.bookedRoomsToday}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Occupied today</p>
                </button>

                <button
                  type="button"
                  onClick={openPaymentVerificationQueue}
                  className="text-left bg-white rounded-2xl border border-amber-300 p-4 sm:p-5 shadow-2xs hover:border-amber-500 transition cursor-pointer"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    Pending Requests
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-amber-900 mt-1.5">
                    {ownerDashboardMetrics.pendingRequests}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-1">
                    {totalPendingPayments} awaiting UPI check
                  </p>
                </button>

                <div className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 shadow-2xs">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Confirmed Bookings
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-emerald-900 mt-1.5">
                    {ownerDashboardMetrics.confirmedBookings}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Services, Rooms &amp; Bikes
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('rooms')}
                  className="text-left bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs hover:border-[#0B2545] transition cursor-pointer"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Today&apos;s Check-ins
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#0B2545] mt-1.5">
                    {ownerDashboardMetrics.todaysCheckIns}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Arriving today</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('rooms')}
                  className="text-left bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs hover:border-[#0B2545] transition cursor-pointer"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Today&apos;s Check-outs
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#0B2545] mt-1.5">
                    {ownerDashboardMetrics.todaysCheckOuts}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Departing today</p>
                </button>

                <div className="bg-[#0B2545] text-white rounded-2xl border border-[#F5B700]/30 p-4 sm:p-5 shadow-2xs">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
                    Total Booking Amount
                  </p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
                    {formatINR(ownerDashboardMetrics.totalBookingAmount)}
                  </p>
                  <p className="text-[11px] text-blue-200 mt-1 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#F5B700]" />
                    Verified UPI: {formatINR(verifiedRevenueTotal)}
                  </p>
                </div>
              </div>

              {/* Recent Room & Bike Bookings Overview */}
              {(roomBookings.length > 0 || rentalBookings.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-base font-bold text-[#0B2545]">
                        Recent Room Bookings ({roomBookings.length})
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('rooms')}
                        className="text-xs font-bold text-[#0B2545] hover:text-[#D99B16] inline-flex items-center gap-1 cursor-pointer"
                      >
                        Manage All <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {roomBookings.length === 0 ? (
                      <p className="text-xs text-slate-500">No room bookings yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {roomBookings.slice(0, 4).map((rb) => (
                          <div key={rb.bookingId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-bold text-[#0B2545] truncate">
                                {rb.customerName} · {rb.roomName}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono-tabular">
                                {rb.bookingId} • {rb.checkInDate} → {rb.checkOutDate}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-mono-tabular font-bold text-[#0B2545]">
                                {formatINR(rb.totalAmount)}
                              </p>
                              <span className="text-[10px] font-bold text-amber-800">{rb.bookingStatus}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-base font-bold text-[#0B2545]">
                        Recent Bike &amp; Scooty Bookings ({rentalBookings.length})
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('bike_rental')}
                        className="text-xs font-bold text-[#0B2545] hover:text-[#D99B16] inline-flex items-center gap-1 cursor-pointer"
                      >
                        Manage All <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {rentalBookings.length === 0 ? (
                      <p className="text-xs text-slate-500">No bike rental bookings yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {rentalBookings.slice(0, 4).map((bk) => (
                          <div key={bk.bookingId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-bold text-[#0B2545] truncate">
                                {bk.customerName} · {bk.vehicleName}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono-tabular">
                                {bk.bookingId} • {bk.startDate} → {bk.returnDate}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-mono-tabular font-bold text-[#0B2545]">
                                {formatINR(bk.rentalCharges)}
                              </p>
                              <span className="text-[10px] font-bold text-amber-800">{bk.bookingStatus}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-2xs">
                <h2 className="font-display text-lg font-bold text-[#0B2545] mb-4">
                  Quick Admin Shortcuts
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {[
                    {
                      tab: 'payments' as AdminTab,
                      title: 'Payment Verification',
                      desc: 'Review & approve UPI payments across all divisions',
                      icon: Wallet,
                    },
                    {
                      tab: 'bungee' as AdminTab,
                      title: 'Bungee Jumping & Combos',
                      desc: 'Official 9-item price list, cab timings & blocked dates',
                      icon: Mountain,
                    },
                    {
                      tab: 'bookings' as AdminTab,
                      title: 'Service Bookings',
                      desc: `${bookings.length} adventure, yatra & travel bookings`,
                      icon: CalendarCheck2,
                    },
                    {
                      tab: 'rooms' as AdminTab,
                      title: 'Room Management',
                      desc: 'Rooms, tariffs, date inventory & room bookings',
                      icon: BedDouble,
                    },
                    {
                      tab: 'bike_rental' as AdminTab,
                      title: 'Bike & Scooty Rental',
                      desc: 'Fleet inventory, date locks & rental bookings',
                      icon: Bike,
                    },
                    {
                      tab: 'documents' as AdminTab,
                      title: 'Customer Documents Vault',
                      desc: 'Admin-only driving licences & ID proofs',
                      icon: FolderLock,
                    },
                  ].map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.tab}
                        type="button"
                        onClick={() => setActiveTab(card.tab)}
                        className="text-left p-4 rounded-2xl border border-slate-200 bg-[#F8FAFD] hover:bg-[#0B2545] hover:text-white hover:border-[#0B2545] transition-colors group cursor-pointer"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="w-9 h-9 rounded-xl bg-[#0B2545] group-hover:bg-[#F5B700] text-[#F5B700] group-hover:text-[#0B2545] flex items-center justify-center transition-colors">
                            <Icon className="w-4 h-4" />
                          </div>
                          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#F5B700]" />
                        </div>
                        <p className="font-display font-bold text-sm">{card.title}</p>
                        <p className="text-xs text-slate-500 group-hover:text-slate-300 mt-0.5">
                          {card.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Suspense fallback={<AdminTabFallback />}>
                <AdminBookingsView
                  mode="bookings"
                  bookings={bookings}
                  payments={payments}
                  logs={logs}
                  services={services}
                  settings={settings}
                  adminEmail={user?.email || ''}
                  loading={loadingData}
                  filterPresetRequest={bookingFilterNonce}
                  onRefresh={() => loadBookingsCore(true)}
                />
              </Suspense>
            </div>
          )}

          {/* LAZY-LOADED TAB VIEWS */}
          <Suspense fallback={<AdminTabFallback />}>
            {(activeTab === 'bookings' ||
              activeTab === 'travel_requests' ||
              activeTab === 'reports') && (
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
                onRefresh={() => loadBookingsCore(true)}
              />
            )}

            {activeTab === 'payments' && (
              <AdminPaymentVerificationView
                bookings={bookings}
                payments={payments}
                roomBookings={roomBookings}
                rentalBookings={rentalBookings}
                adminEmail={user?.email || ''}
                loading={loadingData}
                onRefreshAll={async () => {
                  await Promise.all([
                    loadBookingsCore(true),
                    loadRoomAndBikeBookings(true),
                    onRefreshRooms(),
                    onRefreshRentals(),
                  ]);
                }}
              />
            )}

            {activeTab === 'services' && (
              <div className="space-y-4">
                <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 p-1 rounded-xl shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setCatalogSubTab('services')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                      catalogSubTab === 'services'
                        ? 'bg-[#0B2545] text-[#F5B700]'
                        : 'text-slate-600 hover:text-[#0B2545]'
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    Services &amp; Packages ({services.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogSubTab('offers')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                      catalogSubTab === 'offers'
                        ? 'bg-[#0B2545] text-[#F5B700]'
                        : 'text-slate-600 hover:text-[#0B2545]'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    Offers &amp; Promo Codes ({offers.length})
                  </button>
                </div>
                <AdminCatalogView
                  mode={catalogSubTab}
                  services={services}
                  packages={packages}
                  offers={offers}
                  hasDbServices={hasDbServices}
                  onRefreshSite={onRefreshSite}
                />
              </div>
            )}

            {activeTab === 'bungee' && (
              <AdminBungeeManagementView
                bookings={bookings}
                payments={payments}
                settings={settings}
                adminEmail={user?.email || ''}
                onDataChanged={async () => {
                  await Promise.all([loadBookingsCore(true), onRefreshBungee()]);
                }}
              />
            )}

            {activeTab === 'bike_rental' && (
              <AdminBikeRentalView
                settings={settings}
                adminEmail={user?.email || ''}
                onRefreshPublicRentals={async () => {
                  await Promise.all([
                    onRefreshRentals(),
                    loadedRef.current.paymentsDivisions ? loadRoomAndBikeBookings(true) : Promise.resolve(),
                  ]);
                }}
              />
            )}

            {activeTab === 'rooms' && (
              <AdminRoomManagementView
                adminEmail={user?.email || ''}
                settings={settings}
                onDataChanged={async () => {
                  await Promise.all([
                    onRefreshRooms(),
                    loadedRef.current.paymentsDivisions ? loadRoomAndBikeBookings(true) : Promise.resolve(),
                  ]);
                }}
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

            {activeTab === 'videos' && (
              <AdminVideoManager
                videos={adminHeroVideos}
                onRefresh={async () => {
                  await Promise.all([loadAdminVideos(true), onRefreshSite()]);
                }}
              />
            )}

            {(activeTab === 'gallery' || activeTab === 'settings') && (
              <AdminSiteAndGalleryView
                mode={activeTab}
                settings={settings}
                gallery={gallery}
                onRefreshSite={onRefreshSite}
              />
            )}

            {activeTab === 'documents' && <AdminCustomerDocumentsView />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
