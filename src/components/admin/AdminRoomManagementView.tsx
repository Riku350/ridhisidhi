import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BedDouble,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PaymentStatus,
  RoomAvailabilityStatus,
  RoomBookingRecord,
  RoomBookingStatus,
  RoomCategory,
  RoomDateAllocation,
  RoomFacilities,
  RoomItem,
  WebsiteSettings,
} from '../../types/models';
import {
  adminDeleteRoom,
  adminInitializeStarterRooms,
  adminSaveRoom,
  adminToggleRoomDateBlock,
  adminUpdateRoomBooking,
  ALL_ROOM_BOOKING_STATUSES,
  ALL_ROOM_CATEGORIES,
  computeRoomAvailabilityForRange,
  createDefaultRoomFacilities,
  fetchAdminRoomData,
  getEffectiveTotalRooms,
  ROOM_CATEGORY_LABELS,
  ROOM_FACILITY_META,
} from '../../lib/roomService';
import { fromRoomBookingRecord, printRoomBookingPdf } from '../../lib/roomBookingPdf';
import { ASSET_IMAGES, DEFAULT_ROOM_RULES, OFFICIAL_LOCATION } from '../../lib/defaults';
import { uploadPublicMediaWithFallback } from '../../lib/firebase';
import {
  buildWhatsAppLink,
  compressPublicImage,
  formatINR,
  isValidImageSrc,
  todayIsoDate,
} from '../../lib/utils';

interface AdminRoomManagementViewProps {
  adminEmail: string;
  settings: WebsiteSettings;
  onDataChanged: () => Promise<void> | void;
  onPendingCountChange?: (count: number) => void;
}

type AdminRoomSubTab = 'bookings' | 'rooms' | 'calendar';

function slugifyRoom(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || `room-${Date.now()}`
  );
}

function createEmptyRoomDraft(): RoomItem {
  return {
    id: '',
    slug: '',
    name: '',
    category: 'double_bed_room',
    images: [],
    description: '',
    bedDetails: '1 Queen Double Bed',
    pricePerNight: 1500,
    weekendPrice: 0,
    seasonalPrice: 0,
    seasonalPriceActive: false,
    specialDiscountPercent: 0,
    extraGuestCharge: 0,
    additionalCharges: 0,
    totalRooms: 2,
    maintenanceRooms: 0,
    maxGuestsPerRoom: 2,
    checkInTime: '12:00 PM',
    checkOutTime: '11:00 AM',
    location: OFFICIAL_LOCATION.shortAddress,
    facilities: createDefaultRoomFacilities(),
    otherFacilities: [],
    roomRules: DEFAULT_ROOM_RULES,
    availabilityStatus: 'available',
    active: true,
    sortOrder: 10,
  };
}

export function AdminRoomManagementView({
  adminEmail,
  settings,
  onDataChanged,
  onPendingCountChange,
}: AdminRoomManagementViewProps) {
  const [subTab, setSubTab] = useState<AdminRoomSubTab>('bookings');
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [allocations, setAllocations] = useState<RoomDateAllocation[]>([]);
  const [bookings, setBookings] = useState<RoomBookingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Bookings filter & editing state
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingFilter, setBookingFilter] = useState<'all' | 'pending_payment' | 'confirmed'>('all');
  const [selectedBooking, setSelectedBooking] = useState<RoomBookingRecord | null>(null);
  const [editBookingStatus, setEditBookingStatus] = useState<RoomBookingStatus>('Payment Verification Pending');
  const [editPaymentStatus, setEditPaymentStatus] = useState<PaymentStatus>('Payment Verification Pending');
  const [editAdminNotes, setEditAdminNotes] = useState('');
  const [editRejectionReason, setEditRejectionReason] = useState('');

  // Room editor state
  const [editingRoom, setEditingRoom] = useState<RoomItem | null>(null);
  const [isNewRoom, setIsNewRoom] = useState(false);
  const [otherFacilitiesText, setOtherFacilitiesText] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);

  // Calendar state
  const [calendarRoomId, setCalendarRoomId] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminRoomData();
      setRooms(data.rooms);
      setAllocations(data.allocations);
      setBookings(data.bookings);
      if (data.rooms.length > 0 && !calendarRoomId) {
        setCalendarRoomId(data.rooms[0].id);
      }
      const pending = data.bookings.filter(
        (b) => b.paymentStatus === 'Payment Verification Pending',
      ).length;
      onPendingCountChange?.(pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load room management data.');
    } finally {
      setLoading(false);
    }
  }, [calendarRoomId, onPendingCountChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const pendingPaymentCount = useMemo(
    () => bookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length,
    [bookings],
  );

  const filteredBookings = useMemo(() => {
    const q = bookingSearch.trim().toLowerCase();
    return bookings.filter((b) => {
      if (bookingFilter === 'pending_payment' && b.paymentStatus !== 'Payment Verification Pending') {
        return false;
      }
      if (bookingFilter === 'confirmed' && b.bookingStatus !== 'Booking Confirmed' && b.bookingStatus !== 'Checked In') {
        return false;
      }
      if (!q) return true;
      return (
        b.bookingId.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.mobile.toLowerCase().includes(q) ||
        b.roomName.toLowerCase().includes(q)
      );
    });
  }, [bookings, bookingSearch, bookingFilter]);

  const handleInitStarterRooms = async () => {
    setBusy(true);
    setError('');
    try {
      await adminInitializeStarterRooms();
      await loadData();
      await onDataChanged();
      showToast('4 starter Rishikesh rooms added to Firestore. You can now edit, price, or add unlimited rooms.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize starter rooms.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadRoomPhoto = async (file: File | undefined) => {
    if (!file || !editingRoom) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const dataUrl = await compressPublicImage(file);
      const uploadedUrl = await uploadPublicMediaWithFallback(
        file,
        `rooms/${editingRoom.id || 'new'}`,
        dataUrl,
      );
      setEditingRoom({
        ...editingRoom,
        images: [...editingRoom.images, uploadedUrl].slice(0, 10),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload room image.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleReplaceRoomPhoto = async (idx: number, file: File | undefined) => {
    if (!file || !editingRoom) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const dataUrl = await compressPublicImage(file);
      const uploadedUrl = await uploadPublicMediaWithFallback(
        file,
        `rooms/${editingRoom.id || 'new'}`,
        dataUrl,
      );
      const updated = [...editingRoom.images];
      updated[idx] = uploadedUrl;
      setEditingRoom({
        ...editingRoom,
        images: updated,
      });
      showToast('Room photo replaced.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to replace room photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSetMainRoomPhoto = (idx: number) => {
    if (!editingRoom || idx <= 0 || idx >= editingRoom.images.length) return;
    const next = [...editingRoom.images];
    const [picked] = next.splice(idx, 1);
    next.unshift(picked);
    setEditingRoom({
      ...editingRoom,
      images: next,
    });
  };

  const handleAddImageUrl = () => {
    if (!editingRoom) return;
    const trimmed = newImageUrl.trim();
    if (!isValidImageSrc(trimmed)) {
      setError('Please enter a valid image URL (https://... or /src/...).');
      return;
    }
    setEditingRoom({
      ...editingRoom,
      images: [...editingRoom.images, trimmed].slice(0, 10),
    });
    setNewImageUrl('');
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoom) return;
    setError('');
    if (editingRoom.name.trim().length < 2) {
      setError('Room name must be at least 2 characters.');
      return;
    }
    const slug = slugifyRoom(editingRoom.slug || editingRoom.name);
    const id = isNewRoom ? `${slug}-${Date.now().toString(36).slice(-4)}` : editingRoom.id;
    const safeTotalRooms = Math.max(1, Math.min(100, Math.round(Number(editingRoom.totalRooms) || 1)));
    const safeMaintenance = Math.max(
      0,
      Math.min(safeTotalRooms, Math.round(Number(editingRoom.maintenanceRooms) || 0)),
    );
    const parsedOtherFacilities = otherFacilitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);

    const toSave: RoomItem = {
      ...editingRoom,
      id,
      slug,
      name: editingRoom.name.trim(),
      bedDetails: editingRoom.bedDetails.trim() || '1 Double Bed',
      location: editingRoom.location.trim() || settings.address,
      pricePerNight: Math.max(0, Math.round(Number(editingRoom.pricePerNight) || 0)),
      weekendPrice: Math.max(0, Math.round(Number(editingRoom.weekendPrice) || 0)),
      seasonalPrice: Math.max(0, Math.round(Number(editingRoom.seasonalPrice) || 0)),
      seasonalPriceActive: Boolean(editingRoom.seasonalPriceActive),
      specialDiscountPercent: Math.max(
        0,
        Math.min(90, Math.round(Number(editingRoom.specialDiscountPercent) || 0)),
      ),
      extraGuestCharge: Math.max(0, Math.round(Number(editingRoom.extraGuestCharge) || 0)),
      additionalCharges: Math.max(0, Math.round(Number(editingRoom.additionalCharges) || 0)),
      totalRooms: safeTotalRooms,
      maintenanceRooms: safeMaintenance,
      maxGuestsPerRoom: Math.max(1, Math.min(20, Math.round(Number(editingRoom.maxGuestsPerRoom) || 2))),
      otherFacilities: parsedOtherFacilities,
      roomRules: (editingRoom.roomRules || '').trim(),
      images: editingRoom.images.length > 0 ? editingRoom.images : [ASSET_IMAGES.roomsHero],
    };

    setBusy(true);
    try {
      await adminSaveRoom(toSave, isNewRoom);
      setEditingRoom(null);
      await loadData();
      await onDataChanged();
      showToast(`Saved room "${toSave.name}" successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save room.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    setBusy(true);
    setError('');
    try {
      await adminDeleteRoom(roomId);
      setConfirmDeleteRoomId(null);
      await loadData();
      await onDataChanged();
      showToast('Room deleted from catalog.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete room.');
    } finally {
      setBusy(false);
    }
  };

  const openBookingEditor = (booking: RoomBookingRecord) => {
    setSelectedBooking(booking);
    setEditBookingStatus(booking.bookingStatus);
    setEditPaymentStatus(booking.paymentStatus);
    setEditAdminNotes(booking.adminNotes || '');
    setEditRejectionReason(booking.rejectionReason || '');
  };

  const handleQuickBookingAction = async (
    booking: RoomBookingRecord,
    bookingStatus: RoomBookingStatus,
    paymentStatus: PaymentStatus,
    timelineNote: string,
  ) => {
    setBusy(true);
    setError('');
    try {
      await adminUpdateRoomBooking({
        booking,
        actorEmail: adminEmail,
        bookingStatus,
        paymentStatus,
        adminNotes: booking.adminNotes,
        rejectionReason: booking.rejectionReason,
        timelineNote,
      });
      await loadData();
      await onDataChanged();
      showToast(`Updated ${booking.bookingId} -> ${bookingStatus} (${paymentStatus}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update room booking.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBookingEdits = async () => {
    if (!selectedBooking) return;
    setBusy(true);
    setError('');
    try {
      await adminUpdateRoomBooking({
        booking: selectedBooking,
        actorEmail: adminEmail,
        bookingStatus: editBookingStatus,
        paymentStatus: editPaymentStatus,
        adminNotes: editAdminNotes,
        rejectionReason: editRejectionReason,
      });
      setSelectedBooking(null);
      await loadData();
      await onDataChanged();
      showToast(`Updated room booking ${selectedBooking.bookingId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save booking updates.');
    } finally {
      setBusy(false);
    }
  };

  // Calendar grid dates
  const calendarDays = useMemo(() => {
    const first = new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1));
    const daysInMonth = new Date(Date.UTC(calendarMonth.year, calendarMonth.month + 1, 0)).getUTCDate();
    const startWeekday = first.getUTCDay();
    const cells: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, day: d });
    }
    return cells;
  }, [calendarMonth]);

  const selectedCalendarRoom = useMemo(
    () => rooms.find((r) => r.id === calendarRoomId) || rooms[0] || null,
    [rooms, calendarRoomId],
  );

  const handleToggleBlockDate = async (roomId: string, iso: string, currentlyBlocked: boolean) => {
    setBusy(true);
    setError('');
    try {
      await adminToggleRoomDateBlock(roomId, iso, !currentlyBlocked);
      await loadData();
      await onDataChanged();
      showToast(!currentlyBlocked ? `Blocked ${iso} for room.` : `Unblocked ${iso} for room.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update room date block.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Navigation */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-extrabold uppercase tracking-wider">
            <BedDouble className="w-3.5 h-3.5 text-[#D99B16]" />
            Dedicated Room Management System
          </span>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-[#0B2545] mt-2">
            Rooms, Live Availability &amp; Room Bookings
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Add unlimited rooms, toggle exact facilities, manually block dates, and verify UPI payments before confirming stays.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('bookings')}
            className={`px-4 py-2 rounded-2xl text-xs font-extrabold cursor-pointer ${
              subTab === 'bookings' ? 'bg-[#0B2545] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Room Bookings ({bookings.length})
            {pendingPaymentCount > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-[#F5B700] text-[#0B2545] text-[10px]">
                {pendingPaymentCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rooms')}
            className={`px-4 py-2 rounded-2xl text-xs font-extrabold cursor-pointer ${
              subTab === 'rooms' ? 'bg-[#0B2545] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Rooms Catalog ({rooms.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('calendar')}
            className={`px-4 py-2 rounded-2xl text-xs font-extrabold cursor-pointer ${
              subTab === 'calendar' ? 'bg-[#0B2545] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Availability Calendar
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] cursor-pointer"
            aria-label="Refresh room data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-xs font-bold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs font-bold text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#0B2545] mx-auto" />
          <p className="text-xs font-bold text-slate-500 mt-3">Loading room management data...</p>
        </div>
      ) : (
        <>
          {/* =============================================================== */}
          {/* SUB-TAB 1: ROOM BOOKINGS & PAYMENT VERIFICATION                 */}
          {/* =============================================================== */}
          {subTab === 'bookings' && (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={bookingSearch}
                    onChange={(e) => setBookingSearch(e.target.value)}
                    placeholder="Search Booking ID, guest name, mobile, or room..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-[#0B2545] outline-none"
                  />
                </div>
                <div className="flex gap-2">
                  {(['all', 'pending_payment', 'confirmed'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setBookingFilter(f)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                        bookingFilter === f
                          ? 'bg-[#0B2545] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {f === 'all' ? 'All' : f === 'pending_payment' ? 'Pending Payment' : 'Confirmed / Checked-In'}
                    </button>
                  ))}
                </div>
              </div>

              {filteredBookings.length === 0 ? (
                <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                  No room bookings match this filter yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredBookings.map((b) => {
                    const matchedRoom = rooms.find((r) => r.id === b.roomId);
                    return (
                      <div
                        key={b.bookingId}
                        className="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-extrabold text-[#0B2545]">
                                {b.bookingId}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                                  b.paymentStatus === 'Payment Verified'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : b.paymentStatus === 'Payment Rejected'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {b.paymentStatus}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-[#0B2545] text-[11px] font-extrabold">
                                {b.bookingStatus}
                              </span>
                            </div>
                            <h3 className="font-display text-base font-extrabold text-[#0B2545] mt-1.5">
                              {b.customerName} • +91 {b.mobile}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              <strong>{b.roomName}</strong> ({b.roomsBooked} room{b.roomsBooked > 1 ? 's' : ''}, {b.guests} guest{b.guests > 1 ? 's' : ''}) •{' '}
                              <strong>
                                {b.checkInDate} → {b.checkOutDate}
                              </strong>{' '}
                              ({b.nights} night{b.nights > 1 ? 's' : ''})
                            </p>
                            {b.specialRequest && (
                              <p className="text-[11px] text-slate-500 mt-1">
                                Request: {b.specialRequest}
                              </p>
                            )}
                          </div>

                          <div className="text-left sm:text-right">
                            <p className="text-lg font-extrabold text-[#0B2545]">
                              {formatINR(b.totalAmount)}
                            </p>
                            <p className="text-[11px] font-semibold text-emerald-700">
                              Online Payable: {formatINR(b.payableNowAmount)}
                            </p>
                            {b.remainingAmount > 0 && (
                              <p className="text-[11px] font-semibold text-amber-800">
                                Remaining: {formatINR(b.remainingAmount)}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Quick Action Row */}
                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                          {b.paymentStatus === 'Payment Verification Pending' && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleQuickBookingAction(
                                    b,
                                    'Booking Confirmed',
                                    'Payment Verified',
                                    'Admin verified UPI payment and confirmed the room booking.',
                                  )
                                }
                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Approve Payment &amp; Confirm Room
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleQuickBookingAction(
                                    b,
                                    'Booking Rejected',
                                    'Payment Rejected',
                                    'Payment not received in bank/UPI account; room booking rejected and slots released.',
                                  )
                                }
                                className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold cursor-pointer"
                              >
                                Reject Payment (Release Room)
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => openBookingEditor(b)}
                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Manage Status / Notes
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              printRoomBookingPdf(
                                fromRoomBookingRecord(b, {
                                  roomRules: matchedRoom?.roomRules,
                                  checkInTime: matchedRoom?.checkInTime,
                                  checkOutTime: matchedRoom?.checkOutTime,
                                  location: matchedRoom?.location,
                                }),
                                settings,
                              )
                            }
                            className="px-3.5 py-2 rounded-xl bg-[#0B2545] hover:bg-[#133A6B] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                            Room PDF
                          </button>

                          <a
                            href={buildWhatsAppLink(
                              b.mobile,
                              `Namaste ${b.customerName}, update on your Riddhi Siddhi Yatra Club Room Booking (${b.bookingId}) for ${b.roomName} (${b.checkInDate} to ${b.checkOutDate}): Status is ${b.bookingStatus} | Payment: ${b.paymentStatus}.`,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-2 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                            WhatsApp Guest
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 2: UNLIMITED ROOMS CATALOG & EDITOR                     */}
          {/* =============================================================== */}
          {subTab === 'rooms' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-bold text-slate-600">
                  Manage unlimited Rishikesh rooms. All changes update the public Room Booking page immediately.
                </p>
                <div className="flex flex-wrap gap-2">
                  {rooms.length === 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleInitStarterRooms()}
                      className="px-4 py-2.5 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4 text-[#D99B16]" />
                      Initialize 4 Starter Rishikesh Rooms
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewRoom(true);
                      setOtherFacilitiesText('');
                      setEditingRoom(createEmptyRoomDraft());
                    }}
                    className="px-4 py-2.5 rounded-2xl bg-[#0B2545] hover:bg-[#133A6B] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-[#F5B700]" />
                    Add New Room
                  </button>
                </div>
              </div>

              {rooms.length === 0 ? (
                <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
                  <BedDouble className="w-10 h-10 text-slate-400 mx-auto" />
                  <h3 className="font-display text-lg font-extrabold text-[#0B2545]">
                    No Custom Rooms Saved in Firestore Yet
                  </h3>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Click &ldquo;Initialize 4 Starter Rishikesh Rooms&rdquo; to load editable room templates into Firestore, or click &ldquo;Add New Room&rdquo; to create your own from scratch.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {rooms.map((room) => {
                    const today = todayIsoDate();
                    const dTomorrow = new Date(`${today}T00:00:00Z`);
                    dTomorrow.setUTCDate(dTomorrow.getUTCDate() + 1);
                    const tomorrow = dTomorrow.toISOString().slice(0, 10);
                    const todayAvail = computeRoomAvailabilityForRange(room, allocations, today, tomorrow, 1);
                    const todayBookedUnits = new Set(
                      allocations
                        .filter((a) => a.roomId === room.id && a.date === today && a.source === 'booking' && a.unitNumber >= 1)
                        .map((a) => a.unitNumber),
                    ).size;
                    const maintCount = Math.max(0, room.maintenanceRooms || 0);

                    return (
                    <div
                      key={room.id}
                      className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xs flex flex-col sm:flex-row"
                    >
                      <div className="sm:w-44 h-44 sm:h-auto bg-slate-100 shrink-0 relative">
                        <img
                          src={room.images[0] || ASSET_IMAGES.roomsHero}
                          alt={room.name}
                          className="w-full h-full object-cover"
                        />
                        <span
                          className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                            room.active && room.availabilityStatus === 'available'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-700 text-white'
                          }`}
                        >
                          {room.active ? room.availabilityStatus : 'Hidden'}
                        </span>
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#D99B16]">
                                {ROOM_CATEGORY_LABELS[room.category]}
                              </span>
                              <h3 className="font-display text-base font-extrabold text-[#0B2545]">
                                {room.name}
                              </h3>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-display text-base font-extrabold text-[#0B2545] block">
                                {formatINR(room.pricePerNight)}/nt
                              </span>
                              {room.specialDiscountPercent && room.specialDiscountPercent > 0 ? (
                                <span className="text-[10px] font-bold text-emerald-700">
                                  {room.specialDiscountPercent}% OFF
                                </span>
                              ) : null}
                            </div>
                          </div>

                          {/* Live Today Inventory Breakdown */}
                          <div className="grid grid-cols-4 gap-1.5 text-center">
                            <div className="rounded-xl bg-slate-50 border border-slate-200 py-1 px-1">
                              <p className="text-[9px] font-bold uppercase text-slate-500">Total</p>
                              <p className="text-xs font-mono-tabular font-extrabold text-[#0B2545]">{room.totalRooms}</p>
                            </div>
                            <div className="rounded-xl bg-emerald-50 border border-emerald-200 py-1 px-1">
                              <p className="text-[9px] font-bold uppercase text-emerald-700">Avail</p>
                              <p className="text-xs font-mono-tabular font-extrabold text-emerald-900">{todayAvail.availableRooms}</p>
                            </div>
                            <div className="rounded-xl bg-blue-50 border border-blue-200 py-1 px-1">
                              <p className="text-[9px] font-bold uppercase text-blue-700">Booked</p>
                              <p className="text-xs font-mono-tabular font-extrabold text-[#0B2545]">{todayBookedUnits}</p>
                            </div>
                            <div className="rounded-xl bg-amber-50 border border-amber-200 py-1 px-1">
                              <p className="text-[9px] font-bold uppercase text-amber-800">Maint</p>
                              <p className="text-xs font-mono-tabular font-extrabold text-amber-950">{maintCount}</p>
                            </div>
                          </div>

                          <p className="text-[11px] text-slate-600">
                            Max <strong>{room.maxGuestsPerRoom} guests</strong> • {room.bedDetails}
                            {room.weekendPrice && room.weekendPrice > 0 ? ` • Wknd ${formatINR(room.weekendPrice)}` : ''}
                            {room.seasonalPriceActive && room.seasonalPrice ? ` • Season ${formatINR(room.seasonalPrice)}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setIsNewRoom(false);
                              setOtherFacilitiesText((room.otherFacilities || []).join(', '));
                              setEditingRoom({ ...room, facilities: { ...room.facilities } });
                            }}
                            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit Room
                          </button>

                          {confirmDeleteRoomId === room.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteRoom(room.id)}
                                className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRoomId(null)}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRoomId(room.id)}
                              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 3: ROOM AVAILABILITY CALENDAR & MANUAL DATE BLOCKING    */}
          {/* =============================================================== */}
          {subTab === 'calendar' && (
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-5">
              {!selectedCalendarRoom ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  Add or initialize rooms first to manage date-wise availability and manual blocks.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <CalendarIcon className="w-5 h-5 text-[#D99B16]" />
                      <select
                        value={selectedCalendarRoom.id}
                        onChange={(e) => setCalendarRoomId(e.target.value)}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm font-bold text-[#0B2545] outline-none"
                      >
                        {rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.totalRooms} rooms total)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCalendarMonth((m) =>
                            m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 },
                          )
                        }
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-sm font-extrabold text-[#0B2545] min-w-[140px] text-center">
                        {new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1)).toLocaleDateString('en-IN', {
                          month: 'long',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCalendarMonth((m) =>
                            m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 },
                          )
                        }
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600">
                    Click any date cell below to manually <strong>Block / Unblock</strong> all units of{' '}
                    <strong>{selectedCalendarRoom.name}</strong> for that night. Booked units update automatically when bookings are created or cancelled.
                  </p>

                  <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-extrabold text-slate-500">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                      <div key={d} className="py-1">
                        {d}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-2">
                    {calendarDays.map((cell, idx) => {
                      if (!cell) return <div key={`empty-${idx}`} />;
                      const dayItems = allocations.filter(
                        (a) => a.roomId === selectedCalendarRoom.id && a.date === cell.iso,
                      );
                      const isBlocked = dayItems.some((a) => a.source === 'admin_block' || a.unitNumber === 0);
                      const bookedCount = new Set(
                        dayItems.filter((a) => a.source === 'booking' && a.unitNumber >= 1).map((a) => a.unitNumber),
                      ).size;
                      const effectiveUnits = getEffectiveTotalRooms(selectedCalendarRoom);
                      const freeCount = isBlocked ? 0 : Math.max(0, effectiveUnits - bookedCount);

                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleBlockDate(selectedCalendarRoom.id, cell.iso, isBlocked)}
                          className={`p-2 rounded-2xl border text-left transition-all cursor-pointer ${
                            isBlocked
                              ? 'bg-rose-50 border-rose-300 text-rose-900'
                              : freeCount === 0
                                ? 'bg-amber-50 border-amber-300 text-amber-950'
                                : 'bg-emerald-50/50 border-emerald-200 hover:border-[#0B2545] text-[#0B2545]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold">{cell.day}</span>
                            {isBlocked && <Lock className="w-3 h-3 text-rose-600" />}
                          </div>
                          <p className="text-[10px] font-bold mt-1">
                            {isBlocked
                              ? 'Blocked'
                              : `${freeCount}/${effectiveUnits} free`}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* =================================================================== */}
      {/* MODAL: ADD / EDIT ROOM                                              */}
      {/* =================================================================== */}
      {editingRoom && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingRoom(null)}
        >
          <form
            onSubmit={handleSaveRoom}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="bg-[#0B2545] text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold">
                {isNewRoom ? 'Add New Rishikesh Room' : `Edit Room: ${editingRoom.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Room Name *</label>
                  <input
                    type="text"
                    required
                    value={editingRoom.name}
                    onChange={(e) => setEditingRoom({ ...editingRoom, name: e.target.value })}
                    placeholder="e.g. Deluxe Ganga View AC Room"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-[#0B2545]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Room Category *</label>
                  <select
                    value={editingRoom.category}
                    onChange={(e) => setEditingRoom({ ...editingRoom, category: e.target.value as RoomCategory })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-[#0B2545]"
                  >
                    {ALL_ROOM_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {ROOM_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Room Price Management */}
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B2545]">
                  Room Price Management
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Per Night Price (₹) *</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={editingRoom.pricePerNight}
                      onChange={(e) => setEditingRoom({ ...editingRoom, pricePerNight: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0B2545]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Weekend Price (Fri–Sat ₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingRoom.weekendPrice || 0}
                      onChange={(e) => setEditingRoom({ ...editingRoom, weekendPrice: Number(e.target.value) })}
                      placeholder="0 = same as normal"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0B2545]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Seasonal Price (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingRoom.seasonalPrice || 0}
                      onChange={(e) => setEditingRoom({ ...editingRoom, seasonalPrice: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0B2545]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Special Discount (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={editingRoom.specialDiscountPercent || 0}
                      onChange={(e) =>
                        setEditingRoom({ ...editingRoom, specialDiscountPercent: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0B2545]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Extra Guest Charge (₹/nt)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingRoom.extraGuestCharge || 0}
                      onChange={(e) =>
                        setEditingRoom({ ...editingRoom, extraGuestCharge: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0B2545]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Additional Charges (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingRoom.additionalCharges}
                      onChange={(e) => setEditingRoom({ ...editingRoom, additionalCharges: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0B2545]"
                    />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B2545] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingRoom.seasonalPriceActive)}
                    onChange={(e) =>
                      setEditingRoom({ ...editingRoom, seasonalPriceActive: e.target.checked })
                    }
                    className="accent-[#0B2545]"
                  />
                  Apply Seasonal Price right now (overrides normal/weekend nightly rate)
                </label>
              </div>

              {/* Inventory & Capacity */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Total Rooms *</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={editingRoom.totalRooms}
                    onChange={(e) => setEditingRoom({ ...editingRoom, totalRooms: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-[#0B2545]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Maintenance Rooms</label>
                  <input
                    type="number"
                    min={0}
                    max={editingRoom.totalRooms}
                    value={editingRoom.maintenanceRooms || 0}
                    onChange={(e) =>
                      setEditingRoom({ ...editingRoom, maintenanceRooms: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-[#0B2545]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Max Guests *</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={editingRoom.maxGuestsPerRoom}
                    onChange={(e) => setEditingRoom({ ...editingRoom, maxGuestsPerRoom: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-[#0B2545]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Bed Details *</label>
                  <input
                    type="text"
                    required
                    value={editingRoom.bedDetails}
                    onChange={(e) => setEditingRoom({ ...editingRoom, bedDetails: e.target.value })}
                    placeholder="1 King Double Bed"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#0B2545]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Check-in Time</label>
                  <input
                    type="text"
                    value={editingRoom.checkInTime}
                    onChange={(e) => setEditingRoom({ ...editingRoom, checkInTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#0B2545]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Check-out Time</label>
                  <input
                    type="text"
                    value={editingRoom.checkOutTime}
                    onChange={(e) => setEditingRoom({ ...editingRoom, checkOutTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#0B2545]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Complete Address / Location *</label>
                <input
                  type="text"
                  required
                  value={editingRoom.location}
                  onChange={(e) => setEditingRoom({ ...editingRoom, location: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#0B2545]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Room Description</label>
                <textarea
                  rows={3}
                  value={editingRoom.description}
                  onChange={(e) => setEditingRoom({ ...editingRoom, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#0B2545]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Room Rules (1 per line)</label>
                <textarea
                  rows={3}
                  value={editingRoom.roomRules || ''}
                  onChange={(e) => setEditingRoom({ ...editingRoom, roomRules: e.target.value })}
                  placeholder="Valid photo ID required at check-in..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#0B2545]"
                />
              </div>

              {/* Explicit Facilities Checkboxes (ONLY checked items appear publicly) */}
              <div className="space-y-2.5">
                <label className="block text-[11px] font-bold uppercase text-slate-500">
                  Enabled Facilities (Only checked items show on the website)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ROOM_FACILITY_META.map((f) => {
                    const checked = Boolean(editingRoom.facilities[f.key]);
                    return (
                      <label
                        key={f.key}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                          checked
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setEditingRoom({
                              ...editingRoom,
                              facilities: {
                                ...editingRoom.facilities,
                                [f.key]: e.target.checked,
                              } as RoomFacilities,
                            })
                          }
                          className="accent-[#0B2545]"
                        />
                        <span>{f.shortLabel}</span>
                      </label>
                    );
                  })}
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Other Facilities (comma separated, optional)
                  </label>
                  <input
                    type="text"
                    value={otherFacilitiesText}
                    onChange={(e) => setOtherFacilitiesText(e.target.value)}
                    placeholder="e.g. Electric Kettle, Room Service, Yoga Mat, Lift"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#0B2545]"
                  />
                </div>
              </div>

              {/* Room Photo Management (Upload, Set Main, Replace, Delete) */}
              <div className="space-y-2.5">
                <label className="block text-[11px] font-bold uppercase text-slate-500">
                  Room Photo Management ({editingRoom.images.length}/10) — First photo is Main Photo
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {editingRoom.images.map((url, idx) => (
                    <div
                      key={`${url.slice(0, 24)}-${idx}`}
                      className={`rounded-2xl overflow-hidden border-2 bg-slate-50 ${
                        idx === 0 ? 'border-[#F5B700]' : 'border-slate-200'
                      }`}
                    >
                      <div className="relative h-24 bg-slate-100">
                        <img src={url} alt={`Room ${idx + 1}`} className="w-full h-full object-cover" />
                        {idx === 0 && (
                          <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-[#0B2545] text-[#F5B700] text-[10px] font-extrabold inline-flex items-center gap-1">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            Main
                          </span>
                        )}
                      </div>
                      <div className="p-1.5 flex items-center justify-between gap-1 bg-white">
                        {idx > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleSetMainRoomPhoto(idx)}
                            className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Star className="w-3 h-3" />
                            Main
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400 px-1">Cover</span>
                        )}
                        <div className="flex items-center gap-1">
                          <label className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer">
                            <RefreshCw className="w-3 h-3" />
                            Replace
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => void handleReplaceRoomPhoto(idx, e.target.files?.[0])}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingRoom({
                                ...editingRoom,
                                images: editingRoom.images.filter((_, i) => i !== idx),
                              })
                            }
                            aria-label="Delete photo"
                            className="w-6 h-6 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B2545] inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#D99B16]" />
                    {uploadingPhoto ? 'Uploading...' : 'Upload Room Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadRoomPhoto(e.target.files?.[0])}
                    />
                  </label>
                  <div className="flex flex-1 min-w-[200px] gap-1.5">
                    <input
                      type="text"
                      value={newImageUrl}
                      onChange={(e) => setNewImageUrl(e.target.value)}
                      placeholder="Or paste image URL..."
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddImageUrl}
                      className="px-3 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>

              {/* Availability Status & Visibility */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Availability Status
                  </label>
                  <select
                    value={editingRoom.availabilityStatus}
                    onChange={(e) =>
                      setEditingRoom({
                        ...editingRoom,
                        availabilityStatus: e.target.value as RoomAvailabilityStatus,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#0B2545]"
                  >
                    <option value="available">Available for Booking</option>
                    <option value="unavailable">Temporarily Unavailable</option>
                    <option value="maintenance">Under Maintenance</option>
                  </select>
                </div>
                <label className="flex items-center gap-2.5 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-[#0B2545] mt-4 sm:mt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingRoom.active}
                    onChange={(e) => setEditingRoom({ ...editingRoom, active: e.target.checked })}
                    className="accent-[#0B2545]"
                  />
                  Show publicly on Room Booking page
                </label>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-xl bg-[#0B2545] hover:bg-[#133A6B] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-4 h-4 text-[#F5B700]" />
                {busy ? 'Saving...' : 'Save Room'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: MANAGE INDIVIDUAL ROOM BOOKING                               */}
      {/* =================================================================== */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedBooking(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="bg-[#0B2545] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#F5B700]">
                  Room Booking Control
                </p>
                <h3 className="font-display text-lg font-extrabold">{selectedBooking.bookingId}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Booking Status
                </label>
                <select
                  value={editBookingStatus}
                  onChange={(e) => setEditBookingStatus(e.target.value as RoomBookingStatus)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-[#0B2545]"
                >
                  {ALL_ROOM_BOOKING_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                {(editBookingStatus === 'Booking Cancelled' ||
                  editBookingStatus === 'Booking Rejected' ||
                  editBookingStatus === 'Checked Out') && (
                  <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                    Saving this status will automatically release the room&apos;s reserved night slots for future guests.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Payment Status
                </label>
                <select
                  value={editPaymentStatus}
                  onChange={(e) => setEditPaymentStatus(e.target.value as PaymentStatus)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-[#0B2545]"
                >
                  <option value="Payment Verification Pending">Payment Verification Pending</option>
                  <option value="Payment Verified">Payment Verified</option>
                  <option value="Payment Rejected">Payment Rejected</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Internal Admin Notes (Private)
                </label>
                <textarea
                  rows={2}
                  value={editAdminNotes}
                  onChange={(e) => setEditAdminNotes(e.target.value)}
                  placeholder="Room number allotted, UPI reference check note..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#0B2545]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Customer-Visible Rejection / Cancellation Reason (Optional)
                </label>
                <input
                  type="text"
                  value={editRejectionReason}
                  onChange={(e) => setEditRejectionReason(e.target.value)}
                  placeholder="Only fill if rejecting or cancelling"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#0B2545]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedBooking(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveBookingEdits()}
                  className="px-5 py-2 rounded-xl bg-[#0B2545] hover:bg-[#133A6B] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4 text-[#F5B700]" />
                  {busy ? 'Saving...' : 'Update Booking'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
