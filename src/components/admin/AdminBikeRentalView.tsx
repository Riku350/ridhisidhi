import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bike,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  PaymentStatus,
  RentalBookingRecord,
  RentalBookingStatus,
  RentalDateLock,
  RentalDepositStatus,
  RentalPrivateDocumentRecord,
  RentalVehicle,
  RentalVehiclePrivate,
  VehicleAvailabilityStatus,
  VehicleCategory,
  WebsiteSettings,
} from '../../types/models';
import {
  adminDeleteRentalVehicle,
  adminInitializeStarterFleet,
  adminSaveRentalVehicle,
  adminToggleVehicleDateBlock,
  adminUpdateRentalBooking,
  ALL_RENTAL_STATUSES,
  fetchAdminBikeRentalData,
  fetchRentalBookingDocuments,
  formatDateReadable,
  formatTime12Hour,
  VEHICLE_CATEGORY_LABELS,
} from '../../lib/bikeRentalService';
import { generateBikeRentalPdf } from '../../lib/bikeRentalPdf';
import {
  DEFAULT_DEPOSIT_REFUND_POLICY,
  DEFAULT_RENTAL_TERMS,
} from '../../lib/defaults';
import {
  getPrivateDocumentDownloadUrlAdmin,
  uploadPublicMediaWithFallback,
} from '../../lib/firebase';
import { buildWhatsAppLink, compressPublicImage, formatINR, isValidImageSrc } from '../../lib/utils';
import { SafeImage } from '../SafeImage';
import { useToast } from '../Toast';

type BikeAdminSubTab = 'bookings' | 'fleet' | 'calendar' | 'deposits';

interface AdminBikeRentalViewProps {
  settings: WebsiteSettings;
  adminEmail: string;
  onRefreshPublicRentals: () => Promise<void>;
  onPendingCountChange?: (count: number) => void;
}

const DEPOSIT_STATUS_OPTIONS: RentalDepositStatus[] = [
  'Not Collected',
  'Collected',
  'Refund Pending',
  'Refunded',
  'Adjusted',
];

const PAYMENT_STATUS_OPTIONS: PaymentStatus[] = [
  'Payment Verification Pending',
  'Payment Verified',
  'Payment Rejected',
];

const CATEGORY_OPTIONS: VehicleCategory[] = [
  'scooty',
  'scooter',
  'motorcycle',
  'premium_bike',
  'other',
];

const AVAILABILITY_OPTIONS: { value: VehicleAvailabilityStatus; label: string }[] = [
  { value: 'available', label: 'Available' },
  { value: 'unavailable', label: 'Unavailable' },
  { value: 'maintenance', label: 'Maintenance' },
];

const DOC_CATEGORY_LABELS: Record<string, string> = {
  driving_licence_front: 'Driving Licence (Front)',
  driving_licence_back: 'Driving Licence (Back)',
  additional_id_proof: 'Additional Valid ID Proof',
  customer_live_photo: 'Customer Live / Recent Photo',
};

function createEmptyVehicleDraft(): RentalVehicle {
  return {
    id: '',
    slug: '',
    name: '',
    brand: '',
    model: '',
    category: 'scooty',
    images: [],
    description: '',
    perHourPrice: 0,
    perDayPrice: 500,
    securityDeposit: 1000,
    additionalCharges: 0,
    availabilityStatus: 'available',
    fuelPolicy: 'Same-to-same fuel level at pickup and return',
    helmetAvailability: '2 ISI Helmets Included Free',
    rentalTerms: DEFAULT_RENTAL_TERMS,
    depositRefundPolicy: DEFAULT_DEPOSIT_REFUND_POLICY,
    pickupLocation: 'Anand Dham Ashram, Near Paidal Marg, Laxman Jhula, Rishikesh',
    features: ['Self Start', '2 ISI Helmets', 'Mobile Holder', 'Sanitized Vehicle'],
    minAge: 18,
    requiresDrivingLicence: true,
    requiresAdditionalId: true,
    requiresLivePhoto: false,
    active: true,
    sortOrder: 10,
  };
}

function getStatusBadgeClasses(status: RentalBookingStatus): string {
  if (
    status === 'Booking Confirmed' ||
    status === 'Vehicle Handed Over' ||
    status === 'Booking Completed'
  ) {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (status === 'Booking Rejected' || status === 'Booking Cancelled') {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (status === 'Deposit Refund Pending' || status === 'Vehicle Returned') {
    return 'bg-sky-50 text-sky-800 border-sky-200';
  }
  return 'bg-amber-50 text-amber-900 border-amber-200';
}

export function AdminBikeRentalView({
  settings,
  adminEmail,
  onRefreshPublicRentals,
  onPendingCountChange,
}: AdminBikeRentalViewProps) {
  const { notify } = useToast();
  const [subTab, setSubTab] = useState<BikeAdminSubTab>('bookings');
  const [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<RentalVehicle[]>([]);
  const [privateMap, setPrivateMap] = useState<Record<string, RentalVehiclePrivate>>({});
  const [bookings, setBookings] = useState<RentalBookingRecord[]>([]);
  const [dateLocks, setDateLocks] = useState<RentalDateLock[]>([]);

  // Bookings Filters & Inspector
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBooking, setSelectedBooking] = useState<RentalBookingRecord | null>(null);
  const [bookingDocs, setBookingDocs] = useState<RentalPrivateDocumentRecord[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<RentalPrivateDocumentRecord | null>(null);

  // Inspector Edit State
  const [editStatus, setEditStatus] = useState<RentalBookingStatus>('Booking Request Submitted');
  const [editPaymentStatus, setEditPaymentStatus] = useState<PaymentStatus>(
    'Payment Verification Pending'
  );
  const [editDepositStatus, setEditDepositStatus] = useState<RentalDepositStatus>('Not Collected');
  const [editDepositCollected, setEditDepositCollected] = useState<string>('0');
  const [editDepositRefunded, setEditDepositRefunded] = useState<string>('0');
  const [editDepositNote, setEditDepositNote] = useState<string>('');
  const [editAdminNotes, setEditAdminNotes] = useState<string>('');
  const [editRejectionReason, setEditRejectionReason] = useState<string>('');
  const [savingBooking, setSavingBooking] = useState(false);

  // Vehicle Editor State
  const [editingVehicle, setEditingVehicle] = useState<RentalVehicle | null>(null);
  const [editPrivateReg, setEditPrivateReg] = useState('');
  const [editPrivateInsurance, setEditPrivateInsurance] = useState('');
  const [editPrivateRcNote, setEditPrivateRcNote] = useState('');
  const [editFeaturesText, setEditFeaturesText] = useState('');
  const [newImageUrlInput, setNewImageUrlInput] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [initializingFleet, setInitializingFleet] = useState(false);
  const [confirmDeleteVehicleId, setConfirmDeleteVehicleId] = useState<string | null>(null);

  // Calendar State
  const [calendarVehicleId, setCalendarVehicleId] = useState<string>('');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [blockReasonInput, setBlockReasonInput] = useState('Maintenance / Walk-in Booking');
  const [togglingDate, setTogglingDate] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await fetchAdminBikeRentalData();
      setVehicles(snap.vehicles);
      setPrivateMap(snap.privateMap);
      setBookings(snap.bookings);
      setDateLocks(snap.dateLocks);
      if (snap.vehicles.length > 0 && !calendarVehicleId) {
        setCalendarVehicleId(snap.vehicles[0].id);
      }
      const pending = snap.bookings.filter(
        (b) =>
          b.bookingStatus === 'Booking Request Submitted' ||
          b.bookingStatus === 'Admin Verification Pending' ||
          b.bookingStatus === 'Documents Verification' ||
          b.bookingStatus === 'Payment Pending' ||
          b.bookingStatus === 'Deposit Refund Pending'
      ).length;
      onPendingCountChange?.(pending);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load bike rental admin data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [calendarVehicleId, notify, onPendingCountChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Open Booking Inspector & load private documents
  const openInspector = async (booking: RentalBookingRecord) => {
    setSelectedBooking(booking);
    setEditStatus(booking.bookingStatus);
    setEditPaymentStatus(booking.paymentStatus);
    setEditDepositStatus(booking.depositStatus);
    setEditDepositCollected(String(booking.depositCollectedAmount ?? 0));
    setEditDepositRefunded(String(booking.depositRefundedAmount ?? 0));
    setEditDepositNote(booking.depositRefundNote || '');
    setEditAdminNotes(booking.adminNotes || '');
    setEditRejectionReason(booking.rejectionReason || '');
    setBookingDocs([]);
    setLoadingDocs(true);
    try {
      const docs = await fetchRentalBookingDocuments(booking.bookingId);
      const resolvedDocs = await Promise.all(
        docs.map(async (d) => {
          if (d.dataUrl || !d.storagePath) return d;
          try {
            const url = await getPrivateDocumentDownloadUrlAdmin(d.storagePath);
            return { ...d, dataUrl: url };
          } catch {
            return d;
          }
        })
      );
      setBookingDocs(resolvedDocs);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load private customer documents.', 'error');
    } finally {
      setLoadingDocs(false);
    }
  };

  const handleSaveBookingUpdate = async () => {
    if (!selectedBooking) return;
    setSavingBooking(true);
    try {
      await adminUpdateRentalBooking({
        booking: selectedBooking,
        bookingStatus: editStatus,
        paymentStatus: editPaymentStatus,
        depositStatus: editDepositStatus,
        depositCollectedAmount: Math.max(0, Number(editDepositCollected) || 0),
        depositRefundedAmount: Math.max(0, Number(editDepositRefunded) || 0),
        depositRefundNote: editDepositNote.trim(),
        adminNotes: editAdminNotes.trim(),
        rejectionReason: editRejectionReason.trim(),
        adminEmail,
      });
      notify(`Updated Bike Rental ${selectedBooking.bookingId} (${editStatus}).`, 'success');
      setSelectedBooking(null);
      await Promise.all([loadData(), onRefreshPublicRentals()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update bike rental booking.', 'error');
    } finally {
      setSavingBooking(false);
    }
  };

  // Vehicle Editor Helpers
  const openNewVehicleModal = () => {
    const draft = createEmptyVehicleDraft();
    setEditingVehicle(draft);
    setEditPrivateReg('');
    setEditPrivateInsurance('');
    setEditPrivateRcNote('');
    setEditFeaturesText(draft.features.join(', '));
    setNewImageUrlInput('');
  };

  const openEditVehicleModal = (v: RentalVehicle) => {
    const priv = privateMap[v.id];
    setEditingVehicle({ ...v, images: [...(v.images || [])], features: [...(v.features || [])] });
    setEditPrivateReg(priv?.registrationNumber || '');
    setEditPrivateInsurance(priv?.insuranceValidUntil || '');
    setEditPrivateRcNote(priv?.rcNote || '');
    setEditFeaturesText((v.features || []).join(', '));
    setNewImageUrlInput('');
  };

  const handleVehiclePhotoUpload = async (files: FileList | null) => {
    if (!files || !editingVehicle) return;
    setUploadingPhoto(true);
    try {
      const addedUrls: string[] = [];
      for (const file of Array.from(files).slice(0, 6)) {
        const compressed = await compressPublicImage(file);
        const uploadedUrl = await uploadPublicMediaWithFallback(file, 'rental-vehicles', compressed);
        addedUrls.push(uploadedUrl);
      }
      setEditingVehicle((prev) =>
        prev ? { ...prev, images: [...prev.images, ...addedUrls].slice(0, 10) } : prev
      );
      notify(`Uploaded ${addedUrls.length} vehicle photo(s).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Photo upload failed.', 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAddImageUrl = () => {
    const url = newImageUrlInput.trim();
    if (!url || !editingVehicle) return;
    if (!isValidImageSrc(url)) {
      notify('Enter a valid https:// or / image URL.', 'error');
      return;
    }
    setEditingVehicle({
      ...editingVehicle,
      images: [...editingVehicle.images, url].slice(0, 10),
    });
    setNewImageUrlInput('');
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVehicle) return;
    if (!editingVehicle.name.trim() || !editingVehicle.brand.trim() || !editingVehicle.model.trim()) {
      notify('Please fill Vehicle Name, Brand, and Model.', 'error');
      return;
    }
    if (editingVehicle.perDayPrice <= 0) {
      notify('Per Day Price must be greater than ₹0.', 'error');
      return;
    }

    setSavingVehicle(true);
    try {
      const parsedFeatures = editFeaturesText
        .split(/[\n,]/)
        .map((f) => f.trim())
        .filter(Boolean);

      await adminSaveRentalVehicle(
        {
          ...editingVehicle,
          features: parsedFeatures,
        },
        {
          registrationNumber: editPrivateReg.trim().toUpperCase(),
          insuranceValidUntil: editPrivateInsurance.trim(),
          rcNote: editPrivateRcNote.trim(),
        }
      );
      notify(`Vehicle "${editingVehicle.name}" saved successfully.`, 'success');
      setEditingVehicle(null);
      await Promise.all([loadData(), onRefreshPublicRentals()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save vehicle.', 'error');
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleQuickToggleAvailability = async (v: RentalVehicle) => {
    const nextStatus: VehicleAvailabilityStatus =
      v.availabilityStatus === 'available' ? 'unavailable' : 'available';
    const priv = privateMap[v.id] || {
      vehicleId: v.id,
      registrationNumber: '',
      insuranceValidUntil: '',
      rcNote: '',
    };
    try {
      await adminSaveRentalVehicle({ ...v, availabilityStatus: nextStatus }, priv);
      notify(`${v.name} marked ${nextStatus}.`, 'success');
      await Promise.all([loadData(), onRefreshPublicRentals()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to toggle status.', 'error');
    }
  };

  const handleDeleteVehicle = async (vehicleId: string) => {
    try {
      await adminDeleteRentalVehicle(vehicleId);
      setConfirmDeleteVehicleId(null);
      notify('Vehicle deleted from fleet.', 'info');
      await Promise.all([loadData(), onRefreshPublicRentals()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete vehicle.', 'error');
    }
  };

  const handleInitStarterFleet = async () => {
    setInitializingFleet(true);
    try {
      await adminInitializeStarterFleet();
      notify('4 Rishikesh starter vehicles added to Firestore! Add private RC numbers anytime.', 'success');
      await Promise.all([loadData(), onRefreshPublicRentals()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not initialize starter fleet.', 'error');
    } finally {
      setInitializingFleet(false);
    }
  };

  // Calendar Helpers
  const activeCalendarVehicle = useMemo(
    () => vehicles.find((v) => v.id === calendarVehicleId) || vehicles[0] || null,
    [vehicles, calendarVehicleId]
  );

  const selectedVehicleLocksMap = useMemo(() => {
    const map: Record<string, RentalDateLock> = {};
    if (!activeCalendarVehicle) return map;
    for (const lock of dateLocks) {
      if (lock.vehicleId === activeCalendarVehicle.id) {
        map[lock.date] = lock;
      }
    }
    return map;
  }, [dateLocks, activeCalendarVehicle]);

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDayWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (string | null)[] = [];
    for (let i = 0; i < firstDayWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push(iso);
    }
    return cells;
  }, [calendarMonth]);

  const handleCalendarDateClick = async (dateStr: string) => {
    if (!activeCalendarVehicle) return;
    const existingLock = selectedVehicleLocksMap[dateStr];
    if (existingLock && existingLock.source === 'booking') {
      notify(
        `Date ${formatDateReadable(dateStr)} is locked by customer booking ${existingLock.bookingId}. Cancel/complete that booking to release it.`,
        'info'
      );
      return;
    }
    setTogglingDate(dateStr);
    try {
      const willBlock = !existingLock;
      await adminToggleVehicleDateBlock(
        activeCalendarVehicle.id,
        dateStr,
        willBlock,
        blockReasonInput.trim() || 'Blocked by Admin'
      );
      notify(
        willBlock
          ? `Blocked ${formatDateReadable(dateStr)} for ${activeCalendarVehicle.name}.`
          : `Unblocked ${formatDateReadable(dateStr)} for ${activeCalendarVehicle.name}.`,
        'success'
      );
      await Promise.all([loadData(), onRefreshPublicRentals()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update date block.', 'error');
    } finally {
      setTogglingDate(null);
    }
  };

  // Filtered Bookings & Strictly Separated Financial Summary
  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.bookingStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        b.bookingId.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.mobile.includes(q) ||
        b.vehicleName.toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, searchQuery]);

  const financeSummary = useMemo(() => {
    let verifiedRentalIncome = 0;
    let depositsCurrentlyHeld = 0;
    let depositsRefundPendingCount = 0;
    let depositsRefundPendingAmount = 0;
    let totalDepositsRefunded = 0;

    for (const b of bookings) {
      // Strictly calculate RENTAL INCOME without Security Deposit
      if (
        b.paymentStatus === 'Payment Verified' &&
        b.bookingStatus !== 'Booking Rejected' &&
        b.bookingStatus !== 'Booking Cancelled'
      ) {
        verifiedRentalIncome += Math.max(
          0,
          b.rentalCharges + b.additionalCharges - b.discountAmount
        );
      }

      const collected = b.depositCollectedAmount ?? (b.depositStatus === 'Not Collected' ? 0 : b.securityDeposit);
      const refunded = b.depositRefundedAmount ?? 0;

      if (b.depositStatus === 'Collected' || b.depositStatus === 'Refund Pending') {
        depositsCurrentlyHeld += Math.max(0, collected - refunded);
      }
      if (b.depositStatus === 'Refund Pending' || b.bookingStatus === 'Deposit Refund Pending') {
        depositsRefundPendingCount += 1;
        depositsRefundPendingAmount += Math.max(0, (collected || b.securityDeposit) - refunded);
      }
      if (
        b.depositStatus === 'Refunded' ||
        b.depositStatus === 'Adjusted' ||
        refunded > 0
      ) {
        totalDepositsRefunded +=
          refunded > 0 ? refunded : b.depositStatus === 'Refunded' ? b.securityDeposit : 0;
      }
    }

    return {
      verifiedRentalIncome,
      depositsCurrentlyHeld,
      depositsRefundPendingCount,
      depositsRefundPendingAmount,
      totalDepositsRefunded,
    };
  }, [bookings]);

  const pendingActionCount = useMemo(
    () =>
      bookings.filter(
        (b) =>
          b.bookingStatus === 'Booking Request Submitted' ||
          b.bookingStatus === 'Admin Verification Pending' ||
          b.bookingStatus === 'Documents Verification' ||
          b.bookingStatus === 'Payment Pending'
      ).length,
    [bookings]
  );

  return (
    <div className="space-y-6">
      {/* Header Strip + Sub-Tab Bar */}
      <div className="bg-gradient-to-r from-[#0B2545] to-[#134074] rounded-3xl p-5 sm:p-6 text-white shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center shrink-0">
            <Bike className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              Separate Bike &amp; Scooty Rental Division
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold">
              Bike Rental Management Dashboard
            </h2>
            <p className="text-xs text-slate-200 mt-0.5">
              Private registration numbers &amp; customer driving licences are strictly isolated for authorized admin access only.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewVehicleModal}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-extrabold hover:bg-[#ffca2c] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add New Vehicle
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Fleet
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          {
            id: 'bookings' as BikeAdminSubTab,
            label: 'Rental Requests & Bookings',
            icon: FileText,
            badge: pendingActionCount > 0 ? pendingActionCount : undefined,
          },
          {
            id: 'fleet' as BikeAdminSubTab,
            label: `Fleet & Vehicles (${vehicles.length})`,
            icon: Bike,
          },
          {
            id: 'calendar' as BikeAdminSubTab,
            label: 'Booking Calendar & Blocks',
            icon: CalendarIcon,
          },
          {
            id: 'deposits' as BikeAdminSubTab,
            label: 'Deposits & Revenue Ledger',
            icon: Wallet,
            badge:
              financeSummary.depositsRefundPendingCount > 0
                ? financeSummary.depositsRefundPendingCount
                : undefined,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                active
                  ? 'bg-[#0B2545] text-[#F5B700] shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:border-[#0B2545]/30'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                    active ? 'bg-[#F5B700] text-[#0B2545]' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 flex items-center justify-center gap-2 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#0B2545]" />
          Loading Bike &amp; Scooty Rental records...
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 1: RENTAL REQUESTS & BOOKINGS */}
      {/* ==================================================================== */}
      {!loading && subTab === 'bookings' && (
        <div className="space-y-4">
          {/* Quick KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Total Rental Requests
              </p>
              <p className="font-display text-2xl font-extrabold text-[#0B2545] mt-1 tabular-nums">
                {bookings.length}
              </p>
            </div>
            <div className="bg-amber-50 rounded-2xl border border-amber-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Awaiting Verification
              </p>
              <p className="font-display text-2xl font-extrabold text-amber-950 mt-1 tabular-nums">
                {pendingActionCount}
              </p>
            </div>
            <div className="bg-emerald-50 rounded-2xl border border-emerald-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Verified Rental Income
              </p>
              <p className="font-display text-2xl font-extrabold text-emerald-950 mt-1 tabular-nums">
                {formatINR(financeSummary.verifiedRentalIncome)}
              </p>
            </div>
            <div className="bg-[#EFF6FF] rounded-2xl border border-blue-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B2545]">
                Deposits Currently Held
              </p>
              <p className="font-display text-2xl font-extrabold text-[#0B2545] mt-1 tabular-nums">
                {formatINR(financeSummary.depositsCurrentlyHeld)}
              </p>
            </div>
          </div>

          {/* Search & Status Filter */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Booking ID (RSBR-...), customer name, mobile, or vehicle..."
                className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[42px] px-3.5 py-2 text-sm font-semibold text-[#0B2545] border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#0B2545]"
            >
              <option value="all">All Status Stages ({bookings.length})</option>
              {ALL_RENTAL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st} ({bookings.filter((b) => b.bookingStatus === st).length})
                </option>
              ))}
            </select>
          </div>

          {filteredBookings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <Bike className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-display font-bold text-[#0B2545]">No bike rental bookings found</p>
              <p className="text-xs text-slate-500">
                New customer bike &amp; scooty booking requests will appear here for manual verification.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredBookings.map((b) => {
                const priv = privateMap[b.vehicleId];
                return (
                  <div
                    key={b.bookingId}
                    className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-[#0B2545]/30 transition shadow-2xs"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#0B2545] text-[#F5B700]">
                          {b.bookingId}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${getStatusBadgeClasses(
                            b.bookingStatus
                          )}`}
                        >
                          {b.bookingStatus}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                            b.paymentStatus === 'Payment Verified'
                              ? 'bg-emerald-100 text-emerald-800'
                              : b.paymentStatus === 'Payment Rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {b.paymentStatus}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-blue-50 text-[#0B2545]">
                          Deposit: {b.depositStatus}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="font-display font-bold text-base text-[#0B2545]">
                          {b.customerName}
                        </h3>
                        <span className="text-xs font-mono-tabular text-slate-600">
                          +91 {b.mobile}
                        </span>
                        <span className="text-xs font-bold text-[#134074]">
                          🏍️ {b.vehicleName}
                          {priv?.registrationNumber ? ` (${priv.registrationNumber})` : ''}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600">
                        Pickup: <strong>{formatDateReadable(b.startDate)}</strong> ({formatTime12Hour(b.startTime)})
                        {' → '}
                        Return: <strong>{formatDateReadable(b.returnDate)}</strong> ({formatTime12Hour(b.returnTime)})
                        {' • '}
                        {b.durationDays > 0 ? `${b.durationDays} Day(s)` : `${b.durationHours} Hr(s)`}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-xs pt-0.5">
                        <span className="text-slate-700">
                          Rental: <strong className="font-mono-tabular text-[#0B2545]">{formatINR(b.rentalCharges)}</strong>
                        </span>
                        <span className="text-amber-800">
                          Refundable Deposit:{' '}
                          <strong className="font-mono-tabular">{formatINR(b.securityDeposit)}</strong>
                        </span>
                        <span className="text-slate-700">
                          Total Required:{' '}
                          <strong className="font-mono-tabular text-[#0B2545]">{formatINR(b.totalRequired)}</strong>
                        </span>
                        {b.drivingLicenceNumber && (
                          <span className="font-mono-tabular text-slate-500">
                            DL: {b.drivingLicenceNumber}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void openInspector(b)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-bold hover:bg-[#134074] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Inspect Docs &amp; Manage
                      </button>
                      <a
                        href={buildWhatsAppLink(
                          b.whatsapp || b.mobile,
                          `Namaste ${b.customerName}, regarding your Bike Rental Booking ${b.bookingId} (${b.vehicleName}) with RIDDHI SIDDHI YATRA CLUB, Laxman Jhula, Rishikesh.`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebe5d]"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 2: FLEET & UNLIMITED VEHICLES MANAGEMENT */}
      {/* ==================================================================== */}
      {!loading && subTab === 'fleet' && (
        <div className="space-y-4">
          {vehicles.length === 0 && (
            <div className="bg-gradient-to-r from-[#EFF6FF] to-amber-50 border border-blue-200 rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D99B16]">
                  <Sparkles className="w-4 h-4" />
                  First-Time Fleet Setup
                </p>
                <h3 className="font-display text-lg font-bold text-[#0B2545]">
                  Initialize Starter Rishikesh Fleet in Firestore
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 max-w-xl">
                  Seed 4 ready-to-edit bikes &amp; scooties (Honda Activa 6G, TVS NTorq 125, Royal Enfield Classic 350, Royal Enfield Himalayan 450) into Firestore so you can customize prices, photos, and private registration numbers.
                </p>
              </div>
              <button
                type="button"
                disabled={initializingFleet}
                onClick={() => void handleInitStarterFleet()}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-extrabold hover:bg-[#134074] disabled:opacity-60 cursor-pointer shrink-0"
              >
                {initializingFleet ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Initialize 4 Starter Vehicles
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {vehicles.map((v) => {
              const priv = privateMap[v.id];
              const isConfirmingDel = confirmDeleteVehicleId === v.id;
              return (
                <div
                  key={v.id}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs flex flex-col"
                >
                  <div className="grid grid-cols-12 gap-3 p-4">
                    <div className="col-span-4 aspect-[4/3] rounded-xl bg-slate-100 overflow-hidden">
                      <SafeImage
                        src={v.images[0]}
                        alt={v.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="col-span-8 space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-[#EFF6FF] text-[#0B2545]">
                          {VEHICLE_CATEGORY_LABELS[v.category]}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            v.availabilityStatus === 'available'
                              ? 'bg-emerald-100 text-emerald-800'
                              : v.availabilityStatus === 'maintenance'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {v.availabilityStatus.toUpperCase()}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-base text-[#0B2545] truncate">
                        {v.name}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">
                        {v.brand} • {v.model}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs pt-1">
                        <span className="font-mono-tabular font-extrabold text-[#0B2545]">
                          {formatINR(v.perDayPrice)}/day
                        </span>
                        {(v.perHourPrice ?? 0) > 0 && (
                          <span className="font-mono-tabular text-slate-600">
                            {formatINR(v.perHourPrice ?? 0)}/hr
                          </span>
                        )}
                        <span className="font-mono-tabular font-semibold text-amber-800">
                          Deposit: {formatINR(v.securityDeposit)}
                        </span>
                      </div>

                      {/* Private Admin-Only Reg Badge */}
                      <div className="pt-1 flex items-center gap-1.5 text-[11px] text-slate-600">
                        <Lock className="w-3 h-3 text-[#D99B16] shrink-0" />
                        <span className="font-mono-tabular font-bold text-[#0B2545]">
                          {priv?.registrationNumber || 'No Private Reg # Set'}
                        </span>
                        <span className="text-[10px] text-slate-400">(Admin-Only)</span>
                      </div>
                    </div>
                  </div>

                  {/* Required docs summary + Actions */}
                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 mt-auto">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-slate-600">
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                        Min Age {v.minAge}+
                      </span>
                      {v.requiresDrivingLicence && (
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                          DL Mandatory
                        </span>
                      )}
                      {v.requiresAdditionalId && (
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                          2nd ID Mandatory
                        </span>
                      )}
                      {v.requiresLivePhoto && (
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                          Live Photo
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleQuickToggleAvailability(v)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-300 text-[#0B2545] hover:bg-slate-100 cursor-pointer"
                      >
                        {v.availabilityStatus === 'available' ? 'Mark Unavailable' : 'Mark Available'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditVehicleModal(v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#0B2545] text-[#F5B700] hover:bg-[#134074] cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      {!isConfirmingDel ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteVehicleId(v.id)}
                          aria-label={`Delete ${v.name}`}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteVehicle(v.id)}
                            className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Confirm Del
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteVehicleId(null)}
                            className="px-2 py-1 rounded-lg bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 3: INTERACTIVE VEHICLE BOOKING CALENDAR & DATE BLOCKS */}
      {/* ==================================================================== */}
      {!loading && subTab === 'calendar' && (
        <div className="space-y-4">
          {vehicles.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
              Add or initialize vehicles in Fleet Management first to manage their booking calendar.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Calendar Grid */}
              <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Select Vehicle Calendar
                    </label>
                    <select
                      value={activeCalendarVehicle?.id || ''}
                      onChange={(e) => setCalendarVehicleId(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-bold text-[#0B2545] border border-slate-300 rounded-xl bg-white"
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} — {VEHICLE_CATEGORY_LABELS[v.category]}
                          {privateMap[v.id]?.registrationNumber
                            ? ` (${privateMap[v.id].registrationNumber})`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 self-end">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(
                          new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                        )
                      }
                      aria-label="Previous month"
                      className="w-10 h-10 rounded-xl border border-slate-300 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-display font-bold text-sm text-[#0B2545] min-w-[130px] text-center">
                      {calendarMonth.toLocaleString('en-IN', { month: 'long', year: 'numeric' })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(
                          new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                        )
                      }
                      aria-label="Next month"
                      className="w-10 h-10 rounded-xl border border-slate-300 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-emerald-50 border border-emerald-300" />
                    Open (Click to Block)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-amber-100 border border-amber-400" />
                    Admin Blocked (Click to Unblock)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-[#0B2545]" />
                    Customer Booked
                  </span>
                </div>

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold uppercase text-slate-400">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>

                {/* Calendar Cells */}
                <div className="grid grid-cols-7 gap-1.5">
                  {calendarDays.map((dateStr, idx) => {
                    if (!dateStr) {
                      return <div key={`empty-${idx}`} className="h-14 rounded-xl bg-slate-50/50" />;
                    }
                    const lock = selectedVehicleLocksMap[dateStr];
                    const isBooked = lock?.source === 'booking';
                    const isAdminBlock = lock?.source === 'admin_block';
                    const isBusy = togglingDate === dateStr;
                    const dayNum = Number(dateStr.slice(-2));

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleCalendarDateClick(dateStr)}
                        title={
                          isBooked
                            ? `Booked: ${lock.bookingId}`
                            : isAdminBlock
                              ? `Admin Blocked: ${lock.note || 'Blocked'} — Click to Unblock`
                              : 'Open — Click to Block Date'
                        }
                        className={`h-14 rounded-xl border p-1.5 flex flex-col items-start justify-between text-left transition cursor-pointer ${
                          isBooked
                            ? 'bg-[#0B2545] text-white border-[#0B2545]'
                            : isAdminBlock
                              ? 'bg-amber-100 text-amber-950 border-amber-400 hover:bg-amber-200'
                              : 'bg-emerald-50/50 text-[#0B2545] border-emerald-200 hover:bg-emerald-100/70'
                        }`}
                      >
                        <span className="text-xs font-extrabold font-mono-tabular">{dayNum}</span>
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : isBooked ? (
                          <span className="text-[9px] font-mono-tabular font-bold text-[#F5B700] truncate w-full">
                            {lock.bookingId.replace('RSBR-', '')}
                          </span>
                        ) : isAdminBlock ? (
                          <span className="text-[9px] font-bold uppercase text-amber-900 truncate w-full">
                            Blocked
                          </span>
                        ) : (
                          <span className="text-[9px] text-emerald-700 font-semibold">Open</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Sidebar: Block Reason & Active Locks */}
              <div className="lg:col-span-4 space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h3 className="font-display font-bold text-base text-[#0B2545]">
                    Manual Date Block Settings
                  </h3>
                  <p className="text-xs text-slate-600">
                    Click any open green date on the calendar to immediately block it from customer online bookings (e.g., for walk-in rentals or servicing).
                  </p>
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Block Reason Note
                    </label>
                    <input
                      type="text"
                      value={blockReasonInput}
                      onChange={(e) => setBlockReasonInput(e.target.value)}
                      placeholder="e.g. Offline Desk Rental / Servicing"
                      className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h4 className="font-display font-bold text-sm text-[#0B2545]">
                    Active Locks for {activeCalendarVehicle?.name}
                  </h4>
                  {Object.values(selectedVehicleLocksMap).length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No booked or blocked dates currently on this vehicle.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {Object.values(selectedVehicleLocksMap)
                        .sort((a, b) => a.date.localeCompare(b.date))
                        .map((lock) => (
                          <div
                            key={lock.id}
                            className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-mono-tabular font-bold text-[#0B2545]">
                                {formatDateReadable(lock.date)}
                              </p>
                              <p className="text-[11px] text-slate-600 truncate">
                                {lock.source === 'booking'
                                  ? `Booked (${lock.bookingId})`
                                  : `Admin: ${lock.note || 'Blocked'}`}
                              </p>
                            </div>
                            {lock.source === 'admin_block' && (
                              <button
                                type="button"
                                onClick={() => void handleCalendarDateClick(lock.date)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-[#0B2545] hover:bg-slate-100 cursor-pointer shrink-0"
                              >
                                Unblock
                              </button>
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 4: DEPOSITS & RENTAL REVENUE LEDGER (STRICT SEPARATION) */}
      {/* ==================================================================== */}
      {!loading && subTab === 'deposits' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#EFF6FF] border border-blue-200 p-4 flex items-start gap-3 text-xs text-[#0B2545]">
            <ShieldCheck className="w-5 h-5 text-[#D99B16] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Strict Accounting Separation: Rental Revenue vs Refundable Deposits</p>
              <p className="mt-0.5 text-slate-600">
                Security deposits are held in trust and NEVER counted inside Verified Rental Income. Track collection and full/partial refunds cleanly below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-emerald-200 p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Verified Rental Income
              </p>
              <p className="font-display text-2xl font-extrabold text-emerald-950 mt-1 tabular-nums">
                {formatINR(financeSummary.verifiedRentalIncome)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Excludes all security deposits</p>
            </div>
            <div className="bg-white rounded-2xl border border-blue-200 p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B2545]">
                Deposits Currently Held
              </p>
              <p className="font-display text-2xl font-extrabold text-[#0B2545] mt-1 tabular-nums">
                {formatINR(financeSummary.depositsCurrentlyHeld)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Refundable liability held</p>
            </div>
            <div className="bg-white rounded-2xl border border-amber-200 p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Deposit Refunds Pending
              </p>
              <p className="font-display text-2xl font-extrabold text-amber-950 mt-1 tabular-nums">
                {formatINR(financeSummary.depositsRefundPendingAmount)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {financeSummary.depositsRefundPendingCount} rider(s) awaiting refund
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Total Deposits Refunded
              </p>
              <p className="font-display text-2xl font-extrabold text-[#0B2545] mt-1 tabular-nums">
                {formatINR(financeSummary.totalDepositsRefunded)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Settled back to customers</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
                <tr>
                  <th className="px-4 py-3">Booking ID</th>
                  <th className="px-4 py-3">Customer &amp; Vehicle</th>
                  <th className="px-4 py-3">Rental Income</th>
                  <th className="px-4 py-3">Security Deposit</th>
                  <th className="px-4 py-3">Deposit Status</th>
                  <th className="px-4 py-3">Refunded</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((b) => (
                  <tr key={b.bookingId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono-tabular font-bold text-[#0B2545]">
                      {b.bookingId}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0B2545]">{b.customerName}</p>
                      <p className="text-[11px] text-slate-500">{b.vehicleName}</p>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular font-bold text-emerald-800">
                      {formatINR(Math.max(0, b.rentalCharges + b.additionalCharges - b.discountAmount))}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular font-bold text-amber-800">
                      {formatINR(b.securityDeposit)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0B2545] font-semibold">
                        {b.depositStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular font-semibold text-slate-700">
                      {formatINR(b.depositRefundedAmount || 0)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openInspector(b)}
                        className="px-3 py-1.5 rounded-lg bg-[#0B2545] text-[#F5B700] font-bold hover:bg-[#134074] cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 1: BOOKING INSPECTOR + PRIVATE DOCUMENT VIEWER + 9-STAGE UPDATE */}
      {/* ==================================================================== */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => setSelectedBooking(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-4xl w-full my-auto max-h-[92vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="sticky top-0 z-10 bg-[#0B2545] text-white px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-mono-tabular text-xs font-bold text-[#F5B700]">
                  {selectedBooking.bookingId}
                </p>
                <h3 className="font-display text-lg sm:text-xl font-bold">
                  {selectedBooking.customerName} — {selectedBooking.vehicleName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-6">
              {/* Customer & Trip Summary Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-1.5 text-xs">
                  <p className="font-bold uppercase tracking-wider text-[#D99B16] text-[11px]">
                    Customer Details
                  </p>
                  <p>
                    Name: <strong className="text-[#0B2545]">{selectedBooking.customerName}</strong> (Age{' '}
                    {selectedBooking.riderAge})
                  </p>
                  <p>
                    Mobile: <strong className="font-mono-tabular">+91 {selectedBooking.mobile}</strong> |
                    WhatsApp: <strong className="font-mono-tabular">+91 {selectedBooking.whatsapp}</strong>
                  </p>
                  {selectedBooking.email && <p>Email: {selectedBooking.email}</p>}
                  <p>Address: {selectedBooking.currentAddress}</p>
                  {selectedBooking.drivingLicenceNumber && (
                    <p>
                      DL Number:{' '}
                      <strong className="font-mono-tabular text-[#0B2545]">
                        {selectedBooking.drivingLicenceNumber}
                      </strong>
                    </p>
                  )}
                  {selectedBooking.additionalIdType && (
                    <p>
                      Additional ID: {selectedBooking.additionalIdType}{' '}
                      {selectedBooking.additionalIdNumber ? `(${selectedBooking.additionalIdNumber})` : ''}
                    </p>
                  )}
                </div>

                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-1.5 text-xs">
                  <p className="font-bold uppercase tracking-wider text-[#D99B16] text-[11px]">
                    Schedule &amp; Financial Split
                  </p>
                  <p>
                    Pickup: <strong>{formatDateReadable(selectedBooking.startDate)}</strong> at{' '}
                    {formatTime12Hour(selectedBooking.startTime)}
                  </p>
                  <p>
                    Return: <strong>{formatDateReadable(selectedBooking.returnDate)}</strong> at{' '}
                    {formatTime12Hour(selectedBooking.returnTime)}
                  </p>
                  <p>Pickup Location: {selectedBooking.pickupLocation}</p>
                  <p>Return Location: {selectedBooking.returnLocation}</p>
                  <div className="pt-1.5 mt-1.5 border-t border-blue-200 grid grid-cols-2 gap-1">
                    <span>
                      Rental: <strong>{formatINR(selectedBooking.rentalCharges)}</strong>
                    </span>
                    <span className="text-amber-800">
                      Deposit: <strong>{formatINR(selectedBooking.securityDeposit)}</strong>
                    </span>
                    <span>
                      Total Required: <strong>{formatINR(selectedBooking.totalRequired)}</strong>
                    </span>
                    <span>
                      Advance: <strong>{formatINR(selectedBooking.advancePayment)}</strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Private Customer Documents Vault */}
              <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display font-bold text-sm text-[#0B2545] flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#D99B16]" />
                    Private Uploaded Customer Documents (Admin-Only Vault)
                  </h4>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {selectedBooking.documentStatus}
                  </span>
                </div>

                {loadingDocs ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading private driving licence &amp; ID documents...
                  </div>
                ) : bookingDocs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No uploaded document files attached to this request. Verify original physical documents at pickup.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    {bookingDocs.map((d) => {
                      const isPdf = d.mimeType === 'application/pdf';
                      return (
                        <div
                          key={d.id}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-col justify-between gap-2"
                        >
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#0B2545]">
                              {DOC_CATEGORY_LABELS[d.category] || d.category}
                            </p>
                            {isPdf ? (
                              <div className="mt-2 h-24 rounded-lg bg-white border border-slate-200 flex flex-col items-center justify-center text-slate-500 gap-1">
                                <FileText className="w-6 h-6 text-[#0B2545]" />
                                <span className="text-[10px] truncate max-w-full px-2">
                                  {d.fileName}
                                </span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(d)}
                                className="mt-2 block w-full h-24 rounded-lg overflow-hidden bg-white border border-slate-200 cursor-pointer"
                              >
                                <img
                                  src={d.dataUrl}
                                  alt={d.fileName}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            {!isPdf && (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(d)}
                                className="flex-1 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-bold text-[#0B2545] hover:bg-slate-100 cursor-pointer"
                              >
                                Enlarge
                              </button>
                            )}
                            <a
                              href={d.dataUrl}
                              download={d.fileName}
                              className="flex-1 py-1 rounded-lg bg-[#0B2545] text-[#F5B700] text-[10px] font-bold text-center hover:bg-[#134074]"
                            >
                              Download
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 9-Stage Status + Payment + Security Deposit Controls */}
              <div className="rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display font-bold text-sm text-[#0B2545]">
                    Update Verification, Payment &amp; Deposit Lifecycle
                  </h4>
                  {/* Quick Action Shortcuts */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditStatus('Booking Confirmed');
                        setEditPaymentStatus('Payment Verified');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 text-[11px] font-bold hover:bg-emerald-200 cursor-pointer"
                    >
                      ✓ Approve &amp; Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditStatus('Vehicle Handed Over');
                        setEditDepositStatus('Collected');
                        setEditDepositCollected(String(selectedBooking.securityDeposit));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-900 text-[11px] font-bold hover:bg-sky-200 cursor-pointer"
                    >
                      🏍️ Hand Over + Collect Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditStatus('Booking Completed');
                        setEditDepositStatus('Refunded');
                        setEditDepositRefunded(String(selectedBooking.securityDeposit));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 text-[11px] font-bold hover:bg-indigo-200 cursor-pointer"
                    >
                      ✓ Refund Deposit &amp; Complete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditStatus('Booking Rejected');
                        setEditPaymentStatus('Payment Rejected');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-900 text-[11px] font-bold hover:bg-rose-200 cursor-pointer"
                    >
                      ✕ Reject
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Booking Stage (9-Step Lifecycle)
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as RentalBookingStatus)}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl bg-white"
                    >
                      {ALL_RENTAL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Payment Verification Status
                    </label>
                    <select
                      value={editPaymentStatus}
                      onChange={(e) => setEditPaymentStatus(e.target.value as PaymentStatus)}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl bg-white"
                    >
                      {PAYMENT_STATUS_OPTIONS.map((ps) => (
                        <option key={ps} value={ps}>
                          {ps}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Security Deposit Status
                    </label>
                    <select
                      value={editDepositStatus}
                      onChange={(e) => setEditDepositStatus(e.target.value as RentalDepositStatus)}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl bg-white"
                    >
                      {DEPOSIT_STATUS_OPTIONS.map((ds) => (
                        <option key={ds} value={ds}>
                          {ds}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Deposit Collected (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editDepositCollected}
                      onChange={(e) => setEditDepositCollected(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Deposit Refunded (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editDepositRefunded}
                      onChange={(e) => setEditDepositRefunded(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Deposit Refund Note / Mode
                    </label>
                    <input
                      type="text"
                      value={editDepositNote}
                      onChange={(e) => setEditDepositNote(e.target.value)}
                      placeholder="e.g. Refunded Cash / UPI at return"
                      className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Internal Admin Notes (Private)
                    </label>
                    <textarea
                      rows={2}
                      value={editAdminNotes}
                      onChange={(e) => setEditAdminNotes(e.target.value)}
                      placeholder="Odometer reading, helmet count, vehicle condition notes..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#0B2545] mb-1">
                      Rejection / Cancellation Note (Shown to Customer)
                    </label>
                    <textarea
                      rows={2}
                      value={editRejectionReason}
                      onChange={(e) => setEditRejectionReason(e.target.value)}
                      placeholder="Reason if rejecting/cancelling request..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                {(editStatus === 'Booking Rejected' ||
                  editStatus === 'Booking Cancelled' ||
                  editStatus === 'Vehicle Returned' ||
                  editStatus === 'Booking Completed') && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                    Saving this status will automatically release the locked dates for this vehicle so other riders can book it.
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  {/* PDF Export Buttons (with Private Registration Number for Admin Signed Agreement) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        generateBikeRentalPdf({
                          kind: 'rental_agreement',
                          booking: selectedBooking,
                          vehicle: vehicles.find((v) => v.id === selectedBooking.vehicleId) || null,
                          registrationNumber: privateMap[selectedBooking.vehicleId]?.registrationNumber,
                          settings,
                          mode: 'download',
                        })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-xs font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Agreement PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        generateBikeRentalPdf({
                          kind: 'rental_invoice',
                          booking: selectedBooking,
                          vehicle: vehicles.find((v) => v.id === selectedBooking.vehicleId) || null,
                          registrationNumber: privateMap[selectedBooking.vehicleId]?.registrationNumber,
                          settings,
                          mode: 'download',
                        })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-xs font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Invoice PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        generateBikeRentalPdf({
                          kind: 'rental_agreement',
                          booking: selectedBooking,
                          vehicle: vehicles.find((v) => v.id === selectedBooking.vehicleId) || null,
                          registrationNumber: privateMap[selectedBooking.vehicleId]?.registrationNumber,
                          settings,
                          mode: 'print',
                        })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-[#0B2545] text-xs font-bold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={savingBooking}
                    onClick={() => void handleSaveBookingUpdate()}
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] text-[#F5B700] text-sm font-extrabold hover:bg-[#134074] disabled:opacity-60 cursor-pointer"
                  >
                    {savingBooking ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    Save Booking Update
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox for Enlarged Private Customer Document */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-display font-bold text-sm text-[#0B2545]">
                {DOC_CATEGORY_LABELS[previewDoc.category] || previewDoc.category} — {previewDoc.fileName}
              </p>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewDoc.mimeType === 'application/pdf' ? (
              <iframe
                src={previewDoc.dataUrl}
                title={previewDoc.fileName}
                className="w-full h-[70vh] rounded-xl bg-white border border-slate-200"
              />
            ) : (
              <img
                src={previewDoc.dataUrl}
                alt={previewDoc.fileName}
                className="w-full max-h-[75vh] object-contain rounded-xl bg-slate-100"
              />
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 2: ADD / EDIT VEHICLE + PRIVATE REGISTRATION VAULT */}
      {/* ==================================================================== */}
      {editingVehicle && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => setEditingVehicle(null)}
        >
          <form
            onSubmit={handleSaveVehicle}
            className="bg-white rounded-3xl max-w-4xl w-full my-auto max-h-[92vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-[#0B2545] text-white px-5 sm:px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
                  Fleet Catalog Editor
                </p>
                <h3 className="font-display text-lg font-bold">
                  {editingVehicle.id ? `Edit Vehicle: ${editingVehicle.name}` : 'Add New Bike / Scooty'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingVehicle(null)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {/* Public Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Vehicle Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingVehicle.name}
                    onChange={(e) => setEditingVehicle({ ...editingVehicle, name: e.target.value })}
                    placeholder="e.g. Honda Activa 6G"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">Brand *</label>
                  <input
                    type="text"
                    required
                    value={editingVehicle.brand}
                    onChange={(e) => setEditingVehicle({ ...editingVehicle, brand: e.target.value })}
                    placeholder="e.g. Honda / Royal Enfield"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">Model *</label>
                  <input
                    type="text"
                    required
                    value={editingVehicle.model}
                    onChange={(e) => setEditingVehicle({ ...editingVehicle, model: e.target.value })}
                    placeholder="e.g. Activa 6G BS6 (110cc)"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">Category *</label>
                  <select
                    value={editingVehicle.category}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        category: e.target.value as VehicleCategory,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {VEHICLE_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Availability Status
                  </label>
                  <select
                    value={editingVehicle.availabilityStatus}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        availabilityStatus: e.target.value as VehicleAvailabilityStatus,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {AVAILABILITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Minimum Rider Age
                  </label>
                  <input
                    type="number"
                    min={18}
                    max={65}
                    value={editingVehicle.minAge}
                    onChange={(e) =>
                      setEditingVehicle({ ...editingVehicle, minAge: Number(e.target.value) || 18 })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              {/* PRIVATE ADMIN-ONLY REGISTRATION VAULT */}
              <div className="rounded-2xl bg-amber-50/70 border border-amber-300 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                  <Lock className="w-4 h-4 text-amber-700" />
                  <span>Private Admin-Only Vehicle Registration Vault (NEVER Displayed Publicly)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Registration Number (Private)
                    </label>
                    <input
                      type="text"
                      value={editPrivateReg}
                      onChange={(e) => setEditPrivateReg(e.target.value.toUpperCase())}
                      placeholder="e.g. UK-14-AB-1234"
                      className="w-full min-h-[40px] px-3 py-2 text-xs font-mono-tabular uppercase bg-white border border-amber-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Insurance Valid Until
                    </label>
                    <input
                      type="date"
                      value={editPrivateInsurance}
                      onChange={(e) => setEditPrivateInsurance(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 text-xs bg-white border border-amber-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      RC / Office Maintenance Note
                    </label>
                    <input
                      type="text"
                      value={editPrivateRcNote}
                      onChange={(e) => setEditPrivateRcNote(e.target.value)}
                      placeholder="Private RC / service reminder"
                      className="w-full min-h-[40px] px-3 py-2 text-xs bg-white border border-amber-300 rounded-xl"
                    />
                  </div>
                </div>
              </div>

              {/* Pricing & Separate Security Deposit */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Per Day Price (₹) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editingVehicle.perDayPrice}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        perDayPrice: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Per Hour Price (₹, optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingVehicle.perHourPrice}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        perHourPrice: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-800 mb-1">
                    Refundable Deposit (₹) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingVehicle.securityDeposit}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        securityDeposit: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-amber-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Additional Charges (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingVehicle.additionalCharges}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        additionalCharges: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              {/* Multiple Vehicle Photos */}
              <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#0B2545]">
                    Multiple Vehicle Photos ({editingVehicle.images.length}/10)
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-bold hover:bg-[#134074] cursor-pointer">
                    {uploadingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    Upload Photos
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="hidden"
                      onChange={(e) => void handleVehiclePhotoUpload(e.target.files)}
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newImageUrlInput}
                    onChange={(e) => setNewImageUrlInput(e.target.value)}
                    placeholder="Or paste an image URL (https://...)"
                    className="flex-1 min-h-[38px] px-3 py-1.5 text-xs border border-slate-300 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B2545] cursor-pointer"
                  >
                    Add URL
                  </button>
                </div>

                {editingVehicle.images.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {editingVehicle.images.map((imgUrl, idx) => (
                      <div
                        key={`${imgUrl}-${idx}`}
                        className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                      >
                        <SafeImage src={imgUrl} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setEditingVehicle({
                              ...editingVehicle,
                              images: editingVehicle.images.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="Remove photo"
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer shadow"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        {idx === 0 && (
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-[#0B2545]/85 text-[#F5B700] text-[9px] font-bold">
                            Cover
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Mandatory Documents Config */}
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#0B2545]">
                  Admin Document Requirements (Configure Which Customer Documents Are Mandatory)
                </p>
                <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={editingVehicle.requiresDrivingLicence}
                      onChange={(e) =>
                        setEditingVehicle({
                          ...editingVehicle,
                          requiresDrivingLicence: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[#0B2545]"
                    />
                    Driving Licence (Number + Front &amp; Back Images)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={editingVehicle.requiresAdditionalId}
                      onChange={(e) =>
                        setEditingVehicle({
                          ...editingVehicle,
                          requiresAdditionalId: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[#0B2545]"
                    />
                    Additional Valid ID Proof (Aadhaar/Passport)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={editingVehicle.requiresLivePhoto}
                      onChange={(e) =>
                        setEditingVehicle({
                          ...editingVehicle,
                          requiresLivePhoto: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[#0B2545]"
                    />
                    Customer Live / Recent Photograph
                  </label>
                </div>
              </div>

              {/* Policies & Features */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">Fuel Policy</label>
                  <input
                    type="text"
                    value={editingVehicle.fuelPolicy}
                    onChange={(e) =>
                      setEditingVehicle({ ...editingVehicle, fuelPolicy: e.target.value })
                    }
                    className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Helmet Availability
                  </label>
                  <input
                    type="text"
                    value={editingVehicle.helmetAvailability}
                    onChange={(e) =>
                      setEditingVehicle({ ...editingVehicle, helmetAvailability: e.target.value })
                    }
                    className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Default Pickup Location
                  </label>
                  <input
                    type="text"
                    value={editingVehicle.pickupLocation}
                    onChange={(e) =>
                      setEditingVehicle({ ...editingVehicle, pickupLocation: e.target.value })
                    }
                    className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Vehicle Features (comma separated)
                  </label>
                  <input
                    type="text"
                    value={editFeaturesText}
                    onChange={(e) => setEditFeaturesText(e.target.value)}
                    placeholder="Self Start, Disc Brake, USB Charger, 2 ISI Helmets"
                    className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B2545] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingVehicle.description}
                  onChange={(e) =>
                    setEditingVehicle({ ...editingVehicle, description: e.target.value })
                  }
                  placeholder="Describe ride comfort, hill power, mileage, and ideal Rishikesh routes..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Rental Terms &amp; Conditions
                  </label>
                  <textarea
                    rows={3}
                    value={editingVehicle.rentalTerms}
                    onChange={(e) =>
                      setEditingVehicle({ ...editingVehicle, rentalTerms: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Deposit Refund Policy
                  </label>
                  <textarea
                    rows={3}
                    value={editingVehicle.depositRefundPolicy}
                    onChange={(e) =>
                      setEditingVehicle({
                        ...editingVehicle,
                        depositRefundPolicy: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B2545] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingVehicle.active}
                    onChange={(e) =>
                      setEditingVehicle({ ...editingVehicle, active: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#0B2545]"
                  />
                  Show Vehicle Publicly on Bike Rental Page
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingVehicle(null)}
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingVehicle}
                    className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-extrabold hover:bg-[#134074] disabled:opacity-60 cursor-pointer"
                  >
                    {savingVehicle ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    Save Vehicle to Firestore
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
