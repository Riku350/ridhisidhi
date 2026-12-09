import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BedDouble,
  Bike,
  CalendarDays,
  Check,
  CheckCircle2,
  Compass,
  Download,
  Edit3,
  Loader2,
  LogOut,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  TicketCheck,
  Users,
} from 'lucide-react';
import type {
  BookingRecord,
  RentalBookingRecord,
  RentalVehicle,
  RoomBookingRecord,
  RoomItem,
  ServiceItem,
  WebsiteSettings,
} from '../types/models';
import {
  fetchMyCustomerBookings,
  useCustomerAuth,
  type CustomerBookingsBundle,
} from '../lib/customerAuth';
import { formatUserFriendlyError } from '../lib/firebase';
import { generateBrandPdf } from '../lib/pdfTemplates';
import { generateBikeRentalPdf } from '../lib/bikeRentalPdf';
import { fromRoomBookingRecord, printRoomBookingPdf } from '../lib/roomBookingPdf';
import { formatDateReadable, formatTime12Hour } from '../lib/bikeRentalService';
import { ROOM_CATEGORY_LABELS } from '../lib/roomService';
import { buildTelLink, buildWhatsAppLink, formatINR } from '../lib/utils';
import { useToast } from './Toast';

interface MyBookingsSectionProps {
  settings: WebsiteSettings;
  services?: ServiceItem[];
  rentalVehicles?: RentalVehicle[];
  rooms?: RoomItem[];
  onGoToLogin: () => void;
  onExploreServices?: () => void;
}

type CategoryFilter = 'all' | 'services' | 'rooms' | 'rentals';

function statusBadgeClass(status: string): string {
  const lower = status.toLowerCase();
  if (lower.includes('reject') || lower.includes('cancel')) {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (
    lower.includes('confirm') ||
    lower.includes('verif') && !lower.includes('pending') ||
    lower.includes('complet') ||
    lower.includes('checked') ||
    lower.includes('scheduled')
  ) {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  return 'bg-amber-50 text-amber-900 border-amber-200';
}

export function MyBookingsSection({
  settings,
  services = [],
  rentalVehicles = [],
  rooms = [],
  onGoToLogin,
  onExploreServices,
}: MyBookingsSectionProps) {
  const { notify } = useToast();
  const {
    user,
    authReady,
    isCustomerSignedIn,
    customerProfile,
    verifiedMobile10,
    saveCustomerName,
    signOutCustomer,
  } = useCustomerAuth();

  const [bundle, setBundle] = useState<CustomerBookingsBundle>({
    serviceBookings: [],
    roomBookings: [],
    rentalBookings: [],
  });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>('all');

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);

  const loadBookings = useCallback(async () => {
    if (!user || !isCustomerSignedIn) return;
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchMyCustomerBookings(user.uid);
      setBundle(data);
    } catch (err) {
      setLoadError(
        formatUserFriendlyError(err, 'Unable to load your bookings right now. Please tap Refresh.')
      );
    } finally {
      setLoading(false);
    }
  }, [user, isCustomerSignedIn]);

  useEffect(() => {
    if (authReady && isCustomerSignedIn && user) {
      void loadBookings();
    }
  }, [authReady, isCustomerSignedIn, user, loadBookings]);

  const totalCount =
    bundle.serviceBookings.length + bundle.roomBookings.length + bundle.rentalBookings.length;

  const formattedMobile = verifiedMobile10
    ? `+91 ${verifiedMobile10.slice(0, 5)} ${verifiedMobile10.slice(5)}`
    : '';

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    try {
      await saveCustomerName(nameDraft);
      setEditingName(false);
      notify('Name updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save name.', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handleLogout = async () => {
    await signOutCustomer();
    setBundle({ serviceBookings: [], roomBookings: [], rentalBookings: [] });
    notify('You have been logged out.', 'info');
  };

  const showServices = filter === 'all' || filter === 'services';
  const showRooms = filter === 'all' || filter === 'rooms';
  const showRentals = filter === 'all' || filter === 'rentals';

  const visibleCount = useMemo(() => {
    let n = 0;
    if (showServices) n += bundle.serviceBookings.length;
    if (showRooms) n += bundle.roomBookings.length;
    if (showRentals) n += bundle.rentalBookings.length;
    return n;
  }, [bundle, showServices, showRooms, showRentals]);

  if (!authReady) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex items-center justify-center gap-2 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#D99B16]" />
        <span>Checking login status...</span>
      </div>
    );
  }

  if (!isCustomerSignedIn) {
    return (
      <div className="rounded-3xl bg-[#0B2545] border border-[#F5B700]/35 p-6 sm:p-7 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#F5B700]">
            <ShieldCheck className="w-4 h-4" />
            Verified Mobile Account
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
            Login with Mobile OTP to See All Your Bookings
          </h2>
          <p className="text-xs sm:text-sm text-slate-200 max-w-xl">
            View all your Rafting, Bungee, Camping, Chardham, Room &amp; Bike Rental bookings in
            one place and download PDF vouchers anytime.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToLogin}
          className="min-h-[48px] px-6 py-3 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] active:scale-[0.98] text-[#0B2545] font-display font-extrabold text-sm whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
        >
          Login / Sign Up with OTP
        </button>
      </div>
    );
  }

  const downloadServicePdf = (b: BookingRecord) => {
    const matchedService =
      services.find((s) => s.id === b.serviceId || s.name === b.serviceName) || null;
    const tpl =
      b.bookingStatus === 'Booking Confirmed' ||
      b.bookingStatus === 'Service Scheduled' ||
      b.bookingStatus === 'Service Completed'
        ? 'confirmed_voucher'
        : b.paymentStatus === 'Payment Verified'
          ? 'payment_receipt'
          : 'booking_request';

    void generateBrandPdf({
      template: tpl,
      booking: b,
      settings,
      service: matchedService,
      mode: 'download',
    });
  };

  const downloadRoomPdf = (b: RoomBookingRecord) => {
    const matchedRoom = rooms.find((r) => r.id === b.roomId || r.name === b.roomName);
    printRoomBookingPdf(
      fromRoomBookingRecord(b, {
        roomRules: matchedRoom?.roomRules,
        checkInTime: matchedRoom?.checkInTime,
        checkOutTime: matchedRoom?.checkOutTime,
        location: matchedRoom?.location,
      }),
      settings
    );
  };

  const downloadRentalPdf = (b: RentalBookingRecord) => {
    const matchedVehicle =
      rentalVehicles.find((v) => v.id === b.vehicleId || v.name === b.vehicleName) || null;
    void generateBikeRentalPdf({
      kind: 'rental_request_receipt',
      booking: b,
      vehicle: matchedVehicle,
      settings,
      mode: 'download',
    });
  };

  return (
    <div className="space-y-6">
      {/* Verified Customer Profile Header */}
      <div className="rounded-3xl bg-[#0B2545] border border-[#F5B700]/30 p-5 sm:p-6 text-white shadow-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Verified Mobile Login
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white flex flex-wrap items-center gap-2">
              <span>{customerProfile?.name ? customerProfile.name : 'My Bookings'}</span>
              <span className="font-mono-tabular text-sm font-bold text-[#F5B700]">
                {formattedMobile}
              </span>
            </h2>
            {!editingName ? (
              <button
                type="button"
                onClick={() => {
                  setNameDraft(customerProfile?.name || '');
                  setEditingName(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-[#F5B700] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {customerProfile?.name ? 'Edit Name' : 'Add Your Name'}
              </button>
            ) : (
              <form onSubmit={(e) => void handleSaveName(e)} className="flex flex-wrap gap-2 pt-1">
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Enter your full name"
                  maxLength={120}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white text-[#0B2545] text-xs font-semibold outline-none"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F5B700] text-[#0B2545] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {savingName ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingName(false)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadBookings()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#F5B700] ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-300/30 text-xs font-bold text-rose-100 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
          {(
            [
              { id: 'all', label: `All (${totalCount})` },
              { id: 'services', label: `Services & Yatra (${bundle.serviceBookings.length})` },
              { id: 'rooms', label: `Rooms (${bundle.roomBookings.length})` },
              { id: 'rentals', label: `Bike Rental (${bundle.rentalBookings.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#F5B700] text-[#0B2545]'
                  : 'bg-white/10 text-slate-200 hover:bg-white/15'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center gap-3 text-sm text-rose-800">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {loading && totalCount === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-sm font-semibold text-[#0B2545]">
          <Loader2 className="w-5 h-5 animate-spin text-[#D99B16]" />
          <span>Loading your bookings...</span>
        </div>
      ) : visibleCount === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3 shadow-xs">
          <TicketCheck className="w-10 h-10 text-[#D99B16] mx-auto" />
          <p className="font-display font-bold text-lg text-[#0B2545]">
            {totalCount === 0 ? 'No Bookings Linked Yet' : 'No Bookings in This Category'}
          </p>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
            {totalCount === 0
              ? 'Any booking you submit while logged in will automatically appear here with live status and one-tap PDF download. If you booked earlier as a guest, use "Track by Booking ID" below.'
              : 'Switch to "All" to view your other bookings.'}
          </p>
          {onExploreServices && totalCount === 0 && (
            <button
              type="button"
              onClick={onExploreServices}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] text-[#0B2545] text-xs font-extrabold cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              Explore &amp; Book Now
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Standard Service & Bungee Bookings */}
          {showServices &&
            bundle.serviceBookings.map((b) => (
              <article
                key={b.bookingId}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <p className="font-mono-tabular text-xs font-bold text-[#D99B16]">
                      {b.bookingId}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#0B2545] mt-0.5">
                      {b.serviceName}
                      {b.packageName ? ` — ${b.packageName}` : ''}
                    </h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 mt-1.5">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5 text-[#D99B16]" />
                        {b.bookingDate}
                        {b.endDate ? ` → ${b.endDate}` : ''}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#D99B16]" />
                        {b.adults + (b.children || 0)} person
                        {b.adults + (b.children || 0) > 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap sm:flex-col sm:items-end gap-1.5">
                    <span
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${statusBadgeClass(
                        b.bookingStatus
                      )}`}
                    >
                      {b.bookingStatus}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${statusBadgeClass(
                        b.paymentStatus
                      )}`}
                    >
                      {b.paymentStatus}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-[#F4F8FC] rounded-xl p-3 border border-blue-100">
                  <div>
                    <span className="text-slate-500 block">Total Amount</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {b.totalAmount > 0 ? formatINR(b.totalAmount) : 'Desk Quote'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Payable / Advance</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {b.payableNowAmount > 0 ? formatINR(b.payableNowAmount) : 'On Confirmation'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Customer</span>
                    <strong className="text-sm text-[#0B2545] truncate block">{b.customerName}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => downloadServicePdf(b)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                    Download PDF
                  </button>
                  <a
                    href={buildWhatsAppLink(
                      settings.whatsappNumber,
                      `Namaste RIDDHI SIDDHI YATRA CLUB, I need support for Booking ID ${b.bookingId} (${b.serviceName}).`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Contact Support
                  </a>
                  <a
                    href={buildTelLink(settings.callNumber)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#0B2545] text-xs font-bold"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#D99B16]" />
                    Call Desk
                  </a>
                </div>
              </article>
            ))}

          {/* Room Bookings */}
          {showRooms &&
            bundle.roomBookings.map((b) => (
              <article
                key={b.bookingId}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <p className="font-mono-tabular text-xs font-bold text-[#D99B16] inline-flex items-center gap-1">
                      <BedDouble className="w-3.5 h-3.5" />
                      {b.bookingId} • {ROOM_CATEGORY_LABELS[b.roomCategory]}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#0B2545] mt-0.5">
                      {b.roomName}
                    </h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 mt-1.5">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5 text-[#D99B16]" />
                        {b.checkInDate} → {b.checkOutDate} ({b.nights} night{b.nights > 1 ? 's' : ''})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#D99B16]" />
                        {b.guests} guest{b.guests > 1 ? 's' : ''} • {b.roomsBooked} room
                        {b.roomsBooked > 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap sm:flex-col sm:items-end gap-1.5">
                    <span
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${statusBadgeClass(
                        b.bookingStatus
                      )}`}
                    >
                      {b.bookingStatus}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${statusBadgeClass(
                        b.paymentStatus
                      )}`}
                    >
                      {b.paymentStatus}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-[#F4F8FC] rounded-xl p-3 border border-blue-100">
                  <div>
                    <span className="text-slate-500 block">Total Amount</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {formatINR(b.totalAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Advance / Payable</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {formatINR(b.payableNowAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Remaining</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {formatINR(b.remainingAmount)}
                    </strong>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => downloadRoomPdf(b)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                    Download PDF
                  </button>
                  <a
                    href={buildWhatsAppLink(
                      settings.whatsappNumber,
                      `Namaste RIDDHI SIDDHI YATRA CLUB, I need support for Room Booking ID ${b.bookingId} (${b.roomName}, ${b.checkInDate} to ${b.checkOutDate}).`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Contact Support
                  </a>
                  <a
                    href={buildTelLink(settings.callNumber)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#0B2545] text-xs font-bold"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#D99B16]" />
                    Call Desk
                  </a>
                </div>
              </article>
            ))}

          {/* Bike & Scooty Rental Bookings */}
          {showRentals &&
            bundle.rentalBookings.map((b) => (
              <article
                key={b.bookingId}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <p className="font-mono-tabular text-xs font-bold text-[#D99B16] inline-flex items-center gap-1">
                      <Bike className="w-3.5 h-3.5" />
                      {b.bookingId} • Bike &amp; Scooty Rental
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#0B2545] mt-0.5">
                      {b.vehicleName}
                    </h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 mt-1.5">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5 text-[#D99B16]" />
                        {formatDateReadable(b.startDate)} ({formatTime12Hour(b.startTime)}) →{' '}
                        {formatDateReadable(b.returnDate)} ({formatTime12Hour(b.returnTime)})
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap sm:flex-col sm:items-end gap-1.5">
                    <span
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${statusBadgeClass(
                        b.bookingStatus
                      )}`}
                    >
                      {b.bookingStatus}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${statusBadgeClass(
                        b.paymentStatus
                      )}`}
                    >
                      {b.paymentStatus}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-[#F4F8FC] rounded-xl p-3 border border-blue-100">
                  <div>
                    <span className="text-slate-500 block">Total Required</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {formatINR(b.totalRequired)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Refundable Deposit</span>
                    <strong className="font-mono-tabular text-sm text-[#0B2545]">
                      {formatINR(b.securityDeposit)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Deposit Status</span>
                    <strong className="text-sm text-[#0B2545]">{b.depositStatus}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => downloadRentalPdf(b)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                    Download PDF
                  </button>
                  <a
                    href={buildWhatsAppLink(
                      settings.whatsappNumber,
                      `Namaste RIDDHI SIDDHI YATRA CLUB, I need support for Bike Rental Booking ID ${b.bookingId} (${b.vehicleName}).`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Contact Support
                  </a>
                  <a
                    href={buildTelLink(settings.callNumber)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#0B2545] text-xs font-bold"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#D99B16]" />
                    Call Desk
                  </a>
                </div>
              </article>
            ))}
        </div>
      )}
    </div>
  );
}
