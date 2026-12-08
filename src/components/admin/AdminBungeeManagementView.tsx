import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarOff,
  CarTaxiFront,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Heart,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Mountain,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Upload,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BookingRecord,
  BungeeActivityCategory,
  BungeeActivityItem,
  BungeeConfig,
  BungeePricingType,
  PaymentRecord,
  WebsiteSettings,
} from '../../types/models';
import {
  adminDeleteBungeeActivity,
  adminInitializeBungeeDefaults,
  adminSaveBungeeActivity,
  adminSaveBungeeConfig,
  DEFAULT_BUNGEE_ACTIVITIES,
  DEFAULT_BUNGEE_CONFIG,
  fetchAdminBungeeData,
} from '../../lib/bungeeService';
import { adminUpdateBookingStatus } from '../../lib/firestoreService';
import { formatUserFriendlyError, uploadPublicMediaWithFallback } from '../../lib/firebase';
import { ASSET_IMAGES } from '../../lib/defaults';
import {
  buildTelLink,
  buildWhatsAppLink,
  compressPublicImage,
  formatINR,
  todayIsoDate,
} from '../../lib/utils';
import { generateBrandPdf } from '../../lib/pdfTemplates';
import { SafeImage } from '../SafeImage';
import { useToast } from '../Toast';

interface AdminBungeeManagementViewProps {
  bookings: BookingRecord[];
  payments: PaymentRecord[];
  settings: WebsiteSettings;
  adminEmail: string;
  onDataChanged: () => Promise<void>;
}

type BungeeAdminSubTab = 'activities' | 'schedule' | 'bookings';

interface ActivityFormState {
  id?: string;
  name: string;
  category: BungeeActivityCategory;
  price: string;
  pricingType: BungeePricingType;
  includesText: string;
  description: string;
  imageUrl: string;
  highlightLabel: string;
  active: boolean;
  sortOrder: string;
}

const EMPTY_FORM: ActivityFormState = {
  name: '',
  category: 'individual',
  price: '4500',
  pricingType: 'per_person',
  includesText: 'Video & Cab',
  description: '',
  imageUrl: ASSET_IMAGES.bungeeHero,
  highlightLabel: '',
  active: true,
  sortOrder: '10',
};

const PRESET_PHOTOS = [
  { label: 'Bungee Jump', url: ASSET_IMAGES.bungeeHero },
  { label: 'Valley Rope', url: ASSET_IMAGES.valleyRopeJump },
  { label: 'Flying Fox', url: ASSET_IMAGES.flyingFox },
];

export function isBungeeBooking(b: BookingRecord): boolean {
  if (b.serviceId === 'bungee-jumping') return true;
  return /bungee|valley rope|flying fox/i.test(`${b.serviceName} ${b.packageName || ''}`);
}

export function AdminBungeeManagementView({
  bookings,
  payments,
  settings,
  adminEmail,
  onDataChanged,
}: AdminBungeeManagementViewProps) {
  const { notify } = useToast();
  const [subTab, setSubTab] = useState<BungeeAdminSubTab>('activities');
  const [loading, setLoading] = useState(true);
  const [activities, setActivities] = useState<BungeeActivityItem[]>(DEFAULT_BUNGEE_ACTIVITIES);
  const [config, setConfig] = useState<BungeeConfig>(DEFAULT_BUNGEE_CONFIG);
  const [hasDbItems, setHasDbItems] = useState(false);

  // Activity form state
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<ActivityFormState>(EMPTY_FORM);
  const [savingActivity, setSavingActivity] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [initializingDefaults, setInitializingDefaults] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Schedule & config form state
  const [newSlot, setNewSlot] = useState('');
  const [newBlockedDate, setNewBlockedDate] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);

  // Booking management state
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingFilter, setBookingFilter] = useState<'all' | 'pending' | 'confirmed' | 'rejected'>(
    'all'
  );
  const [processingBookingId, setProcessingBookingId] = useState<string | null>(null);
  const [rejectingBookingId, setRejectingBookingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadBungeeData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminBungeeData();
      setActivities(res.activities);
      setConfig(res.config);
      setHasDbItems(res.hasDbItems);
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Could not load Bungee Jumping settings.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadBungeeData();
  }, [loadBungeeData]);

  const bungeeBookings = useMemo(() => bookings.filter(isBungeeBooking), [bookings]);

  const pendingBungeeCount = useMemo(
    () =>
      bungeeBookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length,
    [bungeeBookings]
  );

  const individualList = useMemo(
    () =>
      activities
        .filter((a) => a.category === 'individual')
        .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)),
    [activities]
  );

  const comboList = useMemo(
    () =>
      activities
        .filter((a) => a.category === 'combo')
        .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)),
    [activities]
  );

  const filteredBookings = useMemo(() => {
    const q = bookingSearch.trim().toLowerCase();
    return bungeeBookings.filter((b) => {
      if (bookingFilter === 'pending' && b.paymentStatus !== 'Payment Verification Pending') {
        return false;
      }
      if (bookingFilter === 'confirmed' && b.bookingStatus !== 'Booking Confirmed') {
        return false;
      }
      if (
        bookingFilter === 'rejected' &&
        b.bookingStatus !== 'Booking Rejected' &&
        b.paymentStatus !== 'Payment Rejected'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.bookingId.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.mobile.includes(q) ||
        (b.packageName || '').toLowerCase().includes(q) ||
        b.serviceName.toLowerCase().includes(q)
      );
    });
  }, [bungeeBookings, bookingFilter, bookingSearch]);

  const handleInitializeDefaults = async () => {
    setInitializingDefaults(true);
    try {
      await adminInitializeBungeeDefaults();
      await Promise.all([loadBungeeData(), onDataChanged()]);
      notify('Official 9-item Bungee Jumping & Adventure Combos list saved to Firestore!', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to initialize Bungee price list.'), 'error');
    } finally {
      setInitializingDefaults(false);
    }
  };

  const openCreateForm = (category: BungeeActivityCategory = 'individual') => {
    setForm({
      ...EMPTY_FORM,
      category,
      price: category === 'combo' ? '7000' : '4500',
      sortOrder: String(activities.length + 1),
    });
    setShowForm(true);
  };

  const openEditForm = (item: BungeeActivityItem) => {
    setForm({
      id: item.id,
      name: item.name,
      category: item.category,
      price: String(item.price),
      pricingType: item.pricingType,
      includesText: item.includesText || 'Video & Cab',
      description: item.description || '',
      imageUrl: item.imageUrl || ASSET_IMAGES.bungeeHero,
      highlightLabel: item.highlightLabel || '',
      active: item.active,
      sortOrder: String(item.sortOrder ?? 10),
    });
    setShowForm(true);
  };

  const handlePhotoUpload = async (
    file: File | undefined,
    target: 'activity' | 'hero'
  ) => {
    if (!file) return;
    if (target === 'activity') {
      setUploadingPhoto(true);
      setUploadProgress(10);
    } else {
      setUploadingHero(true);
    }
    try {
      const compressed = await compressPublicImage(file);
      const uploadedUrl = await uploadPublicMediaWithFallback(
        file,
        'bungee-adventure',
        compressed,
        (pct) => {
          if (target === 'activity') setUploadProgress(pct);
        }
      );
      if (target === 'activity') {
        setForm((prev) => ({ ...prev, imageUrl: uploadedUrl }));
      } else {
        setConfig((prev) => ({ ...prev, heroImageUrl: uploadedUrl }));
      }
      notify('Photo uploaded and ready to save.', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Unable to upload photo.'), 'error');
    } finally {
      setUploadingPhoto(false);
      setUploadingHero(false);
      setUploadProgress(0);
    }
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Math.round(Number(form.price));
    if (!form.name.trim()) {
      notify('Please enter the activity or combo name.', 'error');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      notify('Please enter a valid price in INR.', 'error');
      return;
    }

    setSavingActivity(true);
    try {
      // Ensure defaults exist first if admin edits a default item before initializing
      if (!hasDbItems) {
        await adminInitializeBungeeDefaults();
      }
      await adminSaveBungeeActivity({
        id: form.id,
        name: form.name.trim(),
        category: form.category,
        price: numericPrice,
        pricingType: form.pricingType,
        includesText: form.includesText.trim() || 'Video & Cab',
        description: form.description.trim(),
        imageUrl: form.imageUrl.trim() || ASSET_IMAGES.bungeeHero,
        highlightLabel: form.highlightLabel.trim() || undefined,
        active: form.active,
        sortOrder: Math.max(0, Number(form.sortOrder) || 0),
      });
      await Promise.all([loadBungeeData(), onDataChanged()]);
      setShowForm(false);
      notify(
        form.id ? 'Activity updated and published live!' : 'New activity added to live price list!',
        'success'
      );
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to save activity.'), 'error');
    } finally {
      setSavingActivity(false);
    }
  };

  const handleToggleActive = async (item: BungeeActivityItem) => {
    setTogglingId(item.id);
    try {
      if (!hasDbItems) {
        await adminInitializeBungeeDefaults();
      }
      await adminSaveBungeeActivity({
        ...item,
        active: !item.active,
      });
      await Promise.all([loadBungeeData(), onDataChanged()]);
      notify(
        `${item.name} is now ${!item.active ? 'enabled' : 'disabled'} on the website.`,
        'info'
      );
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Could not update status.'), 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteActivity = async (activityId: string) => {
    setDeletingId(activityId);
    try {
      if (!hasDbItems) {
        await adminInitializeBungeeDefaults();
      }
      await adminDeleteBungeeActivity(activityId);
      setConfirmDeleteId(null);
      await Promise.all([loadBungeeData(), onDataChanged()]);
      notify('Activity removed from the Bungee Jumping price list.', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Could not delete activity.'), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleAddSlot = () => {
    const cleaned = newSlot.trim();
    if (!cleaned) return;
    if (config.cabDepartureSlots.includes(cleaned)) {
      notify('That cab timing slot already exists.', 'info');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      cabDepartureSlots: [...prev.cabDepartureSlots, cleaned],
    }));
    setNewSlot('');
  };

  const handleRemoveSlot = (slot: string) => {
    if (config.cabDepartureSlots.length <= 1) {
      notify('At least one cab departure slot must remain active.', 'error');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      cabDepartureSlots: prev.cabDepartureSlots.filter((s) => s !== slot),
    }));
  };

  const handleAddBlockedDate = () => {
    if (!newBlockedDate) return;
    if (config.blockedDates.includes(newBlockedDate)) {
      notify('Date is already blocked.', 'info');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      blockedDates: [...prev.blockedDates, newBlockedDate].sort(),
    }));
    setNewBlockedDate('');
  };

  const handleRemoveBlockedDate = (dateStr: string) => {
    setConfig((prev) => ({
      ...prev,
      blockedDates: prev.blockedDates.filter((d) => d !== dateStr),
    }));
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await adminSaveBungeeConfig(config);
      await Promise.all([loadBungeeData(), onDataChanged()]);
      notify('Cab timings, blocked dates & pickup info updated live!', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to save schedule settings.'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApproveBooking = async (booking: BookingRecord) => {
    setProcessingBookingId(booking.bookingId);
    try {
      const payment = payments.find((p) => p.bookingId === booking.bookingId) || null;
      await adminUpdateBookingStatus({
        booking,
        payment,
        newBookingStatus: 'Booking Confirmed',
        newPaymentStatus: 'Payment Verified',
        adminNotes: booking.adminNotes || 'Verified & confirmed via Bungee Jumping Management.',
        rejectionReason: '',
        actionType: 'bungee_payment_approved',
        actorEmail: adminEmail,
        logNote: 'Bungee Jumping payment verified and booking confirmed by admin.',
      });
      await onDataChanged();
      notify(`Booking ${booking.bookingId} confirmed!`, 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Could not approve booking.'), 'error');
    } finally {
      setProcessingBookingId(null);
    }
  };

  const handleRejectBooking = async (booking: BookingRecord) => {
    const reason = rejectReason.trim() || 'Payment could not be verified or slot unavailable.';
    setProcessingBookingId(booking.bookingId);
    try {
      const payment = payments.find((p) => p.bookingId === booking.bookingId) || null;
      await adminUpdateBookingStatus({
        booking,
        payment,
        newBookingStatus: 'Booking Rejected',
        newPaymentStatus: 'Payment Rejected',
        adminNotes: booking.adminNotes || '',
        rejectionReason: reason,
        actionType: 'bungee_booking_rejected',
        actorEmail: adminEmail,
        logNote: `Bungee booking rejected: ${reason}`,
      });
      setRejectingBookingId(null);
      setRejectReason('');
      await onDataChanged();
      notify(`Booking ${booking.bookingId} marked as rejected.`, 'info');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Could not reject booking.'), 'error');
    } finally {
      setProcessingBookingId(null);
    }
  };

  const renderActivityCard = (item: BungeeActivityItem) => (
    <div
      key={item.id}
      className={`rounded-2xl border p-4 bg-white transition flex flex-col sm:flex-row gap-4 ${
        item.active ? 'border-slate-200' : 'border-slate-200/80 bg-slate-50/70 opacity-80'
      }`}
    >
      <div className="w-full sm:w-28 h-36 sm:h-24 rounded-xl overflow-hidden bg-slate-100 shrink-0 relative">
        <SafeImage
          src={item.imageUrl || ASSET_IMAGES.bungeeHero}
          alt={item.name}
          className="w-full h-full object-cover"
        />
        {!item.active && (
          <span className="absolute inset-0 bg-slate-900/55 text-white text-[10px] font-bold uppercase tracking-wider flex items-center justify-center">
            Hidden
          </span>
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-display font-bold text-base text-[#0B2545] leading-snug">
                {item.name}
              </h4>
              {item.pricingType === 'couple' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-orange-100 text-orange-800 text-[10px] font-extrabold">
                  <Heart className="w-3 h-3" /> Couple (2 Guests)
                </span>
              )}
              {item.highlightLabel && (
                <span className="px-2 py-0.5 rounded-lg bg-[#FEF9E7] text-[#B45309] text-[10px] font-bold">
                  {item.highlightLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-1 line-clamp-2">{item.description}</p>
          </div>

          <div className="text-right shrink-0">
            <p className="font-mono-tabular text-lg font-extrabold text-[#0B2545]">
              {formatINR(item.price)}
            </p>
            <p className="text-[11px] font-semibold text-slate-500">
              {item.pricingType === 'couple' ? 'couple package' : 'per person'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
            <Video className="w-3.5 h-3.5" />
            Includes: {item.includesText || 'Video & Cab'}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={togglingId === item.id}
              onClick={() => void handleToggleActive(item)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                item.active
                  ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
            >
              {togglingId === item.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : item.active ? (
                <ToggleRight className="w-4 h-4 text-emerald-600" />
              ) : (
                <ToggleLeft className="w-4 h-4 text-slate-500" />
              )}
              {item.active ? 'Enabled' : 'Disabled'}
            </button>

            <button
              type="button"
              onClick={() => openEditForm(item)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EFF6FF] text-[#0B2545] text-xs font-bold hover:bg-blue-100 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </button>

            {confirmDeleteId === item.id ? (
              <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 px-2 py-1 rounded-lg">
                <span className="text-[11px] font-bold text-rose-800">Delete?</span>
                <button
                  type="button"
                  disabled={deletingId === item.id}
                  onClick={() => void handleDeleteActivity(item.id)}
                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                >
                  {deletingId === item.id ? '...' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-1.5 py-0.5 rounded bg-white text-slate-600 text-[11px] font-bold cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(item.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-[#071B33] via-[#0B2545] to-[#134074] text-white p-5 sm:p-6 border border-[#F5B700]/30 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white flex items-center justify-center shrink-0 shadow-md">
            <Mountain className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              Dedicated Adventure Control
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold">
              Bungee Jumping &amp; Adventure Combos Management
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Edit official prices, enable/disable combos, upload adventure photos, manage Tapovan cab timings, block dates, and verify bookings in real time.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openCreateForm('individual')}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-extrabold hover:bg-[#ffca2c] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Activity / Combo
          </button>
          <button
            type="button"
            onClick={() => void loadBungeeData()}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {/* Initialize Official Price List Banner */}
      {!loading && !hasDbItems && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-extrabold text-amber-950 inline-flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-700" />
              Official 9-Item Price List Ready to Sync to Firestore
            </p>
            <p className="text-xs text-amber-900">
              Currently serving the built-in official Rishikesh price list (4 Individual Activities + 5 Adventure Combos + 4 Cab Slots). Click below to store all records in Firestore for permanent customization.
            </p>
          </div>
          <button
            type="button"
            disabled={initializingDefaults}
            onClick={() => void handleInitializeDefaults()}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#0B2545] text-[#F5B700] text-xs font-extrabold hover:bg-[#134074] shrink-0 cursor-pointer disabled:opacity-60"
          >
            {initializingDefaults ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Initialize Official 9-Item List
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 p-1.5 rounded-2xl shadow-2xs">
        {[
          {
            id: 'activities' as BungeeAdminSubTab,
            label: `Activities & Combos (${activities.length})`,
            icon: Mountain,
          },
          {
            id: 'schedule' as BungeeAdminSubTab,
            label: `Cab Timings & Dates (${config.cabDepartureSlots.length})`,
            icon: Clock,
          },
          {
            id: 'bookings' as BungeeAdminSubTab,
            label: `Bungee Bookings (${bungeeBookings.length})`,
            icon: CheckCircle2,
            badge: pendingBungeeCount > 0 ? pendingBungeeCount : undefined,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition ${
                active
                  ? 'bg-[#0B2545] text-[#F5B700] shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B2545]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-extrabold">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Add / Edit Activity Modal */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setShowForm(false)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-[#0B2545] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
                  Bungee Price List Editor
                </p>
                <h3 className="font-display text-lg font-bold">
                  {form.id ? 'Edit Activity / Combo Package' : 'Add New Activity or Combo'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveActivity(e)} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Activity / Package Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Bungee Jump + Valley Rope Jump"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Section Category *
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        category: e.target.value as BungeeActivityCategory,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#0B2545]"
                  >
                    <option value="individual">Individual Activity</option>
                    <option value="combo">Special Adventure Combo Package</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Pricing Unit *
                  </label>
                  <select
                    value={form.pricingType}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        pricingType: e.target.value as BungeePricingType,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#0B2545]"
                  >
                    <option value="per_person">Per Person</option>
                    <option value="couple">Couple Package (2 Guests Flat Price)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Official Price (INR ₹) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500000}
                    required
                    value={form.price}
                    onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono-tabular font-bold focus:outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Includes Label
                  </label>
                  <input
                    type="text"
                    value={form.includesText}
                    onChange={(e) => setForm((p) => ({ ...p, includesText: e.target.value }))}
                    placeholder="Video & Cab"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Highlight Label (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.highlightLabel}
                    onChange={(e) => setForm((p) => ({ ...p, highlightLabel: e.target.value }))}
                    placeholder="e.g. Save ₹2,000 or Popular Combo"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Display Order
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={form.sortOrder}
                    onChange={(e) => setForm((p) => ({ ...p, sortOrder: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Activity Description
                  </label>
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Short, clear description of the activity or combo experience..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                  />
                </div>

                {/* Activity Photo Upload & Presets */}
                <div className="sm:col-span-2 space-y-2.5">
                  <label className="block text-xs font-bold text-[#0B2545]">
                    Activity Photo (Upload up to 20 MB or select preset)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                    <div className="w-36 aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                      <SafeImage
                        src={form.imageUrl || ASSET_IMAGES.bungeeHero}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 space-y-2 w-full">
                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer">
                          {uploadingPhoto ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5 text-[#F5B700]" />
                          )}
                          {uploadingPhoto ? `Uploading ${uploadProgress}%` : 'Upload Photo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            disabled={uploadingPhoto}
                            onChange={(e) => {
                              void handlePhotoUpload(e.target.files?.[0], 'activity');
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {PRESET_PHOTOS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, imageUrl: preset.url }))}
                            className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-[#0B2545] cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={form.imageUrl}
                        onChange={(e) => setForm((p) => ({ ...p, imageUrl: e.target.value }))}
                        placeholder="Or paste HTTPS image URL..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0B2545]"
                      />
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2 flex items-center gap-2.5 pt-1">
                  <input
                    id="bungee-active-check"
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))}
                    className="w-4 h-4 accent-[#0B2545]"
                  />
                  <label
                    htmlFor="bungee-active-check"
                    className="text-xs font-bold text-[#0B2545] cursor-pointer"
                  >
                    Show this package live on the public website &amp; booking modal
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingActivity || uploadingPhoto}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-extrabold hover:bg-[#ffca2c] cursor-pointer disabled:opacity-60"
                >
                  {savingActivity ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Save &amp; Publish Live
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUB-TAB 1: ACTIVITIES & COMBOS */}
      {subTab === 'activities' && (
        <div className="space-y-6">
          {/* Individual Activities */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange-600">
                  Section 1
                </p>
                <h3 className="font-display text-lg font-bold text-[#0B2545]">
                  Individual Activities ({individualList.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openCreateForm('individual')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#F5B700]" />
                Add Individual Activity
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {individualList.map(renderActivityCard)}
            </div>
          </div>

          {/* Special Adventure Combo Packages */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D99B16]">
                  Section 2
                </p>
                <h3 className="font-display text-lg font-bold text-[#0B2545]">
                  Special Adventure Combo Packages ({comboList.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openCreateForm('combo')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#F5B700]" />
                Add Combo Package
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {comboList.map(renderActivityCard)}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: CAB TIMINGS, PICKUP INFO & BLOCKED DATES */}
      {subTab === 'schedule' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Cab Departure Slots & Blocked Dates */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0B2545] text-[#F5B700] flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-[#0B2545]">
                    Cab Departure Timings (Tapovan Office)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Shown on the public page and selectable inside the Bungee Booking form.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {config.cabDepartureSlots.map((slot) => (
                  <span
                    key={slot}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#EFF6FF] border border-blue-200 text-xs font-extrabold text-[#0B2545]"
                  >
                    <Clock className="w-3.5 h-3.5 text-orange-600" />
                    {slot}
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot)}
                      aria-label={`Remove ${slot}`}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSlot}
                  onChange={(e) => setNewSlot(e.target.value)}
                  placeholder="e.g. 4:30 PM"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                />
                <button
                  type="button"
                  onClick={handleAddSlot}
                  className="px-4 py-2.5 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer shrink-0"
                >
                  + Add Slot
                </button>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <CalendarOff className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-[#0B2545]">
                    Unavailable / Blocked Booking Dates
                  </h3>
                  <p className="text-xs text-slate-500">
                    Block maintenance, monsoon, or sold-out dates so customers cannot book them.
                  </p>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="date"
                  min={todayIsoDate()}
                  value={newBlockedDate}
                  onChange={(e) => setNewBlockedDate(e.target.value)}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B2545]"
                />
                <button
                  type="button"
                  onClick={handleAddBlockedDate}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 cursor-pointer shrink-0"
                >
                  Block Date
                </button>
              </div>

              {config.blockedDates.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  No dates are currently blocked — open all seven days.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {config.blockedDates.map((dateStr) => (
                    <span
                      key={dateStr}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800"
                    >
                      {dateStr}
                      <button
                        type="button"
                        onClick={() => handleRemoveBlockedDate(dateStr)}
                        className="text-rose-500 hover:text-rose-800 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Hero Image & Info Text */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs h-fit">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FEF9E7] text-[#B45309] flex items-center justify-center">
                <CarTaxiFront className="w-4 h-4" />
              </div>
              <h3 className="font-display font-bold text-base text-[#0B2545]">
                Hero Banner &amp; Important Info
              </h3>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#0B2545]">Section Hero Image</label>
              <div className="aspect-[16/9] rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
                <SafeImage
                  src={config.heroImageUrl || ASSET_IMAGES.bungeeHero}
                  alt="Bungee Hero"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B2545] text-white text-xs font-bold cursor-pointer">
                  {uploadingHero ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-[#F5B700]" />
                  )}
                  Upload Hero Photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingHero}
                    onChange={(e) => {
                      void handlePhotoUpload(e.target.files?.[0], 'hero');
                      e.target.value = '';
                    }}
                  />
                </label>
                {PRESET_PHOTOS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, heroImageUrl: preset.url }))}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-bold text-[#0B2545] hover:bg-slate-50 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B2545] mb-1">
                Pickup Headline
              </label>
              <input
                type="text"
                value={config.pickupHeadline}
                onChange={(e) => setConfig((p) => ({ ...p, pickupHeadline: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B2545] mb-1">
                Pickup &amp; Drop Description
              </label>
              <textarea
                rows={2}
                value={config.pickupDetails}
                onChange={(e) => setConfig((p) => ({ ...p, pickupDetails: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B2545] mb-1">
                Operating Days Headline
              </label>
              <input
                type="text"
                value={config.openDaysHeadline}
                onChange={(e) => setConfig((p) => ({ ...p, openDaysHeadline: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B2545] mb-1">
                Operating Days Details
              </label>
              <textarea
                rows={2}
                value={config.openDaysDetails}
                onChange={(e) => setConfig((p) => ({ ...p, openDaysDetails: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <button
              type="button"
              disabled={savingConfig || uploadingHero}
              onClick={() => void handleSaveConfig()}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5B700] text-[#0B2545] text-sm font-extrabold hover:bg-[#ffca2c] cursor-pointer disabled:opacity-60"
            >
              {savingConfig ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save Schedule &amp; Settings
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: BUNGEE BOOKING REQUESTS */}
      {subTab === 'bookings' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${bungeeBookings.length})` },
                  { id: 'pending', label: `Pending (${pendingBungeeCount})` },
                  {
                    id: 'confirmed',
                    label: `Confirmed (${bungeeBookings.filter((b) => b.bookingStatus === 'Booking Confirmed').length})`,
                  },
                  {
                    id: 'rejected',
                    label: `Rejected (${bungeeBookings.filter((b) => b.bookingStatus === 'Booking Rejected').length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBookingFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                    bookingFilter === f.id
                      ? 'bg-[#0B2545] text-[#F5B700]'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                placeholder="Search ID, name, mobile, combo..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0B2545]"
              />
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
              <Mountain className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-display font-bold text-sm text-[#0B2545]">
                No Bungee Jumping booking requests match this filter yet.
              </p>
              <p className="text-xs text-slate-500">
                New customer bookings from the Bungee Jumping &amp; Adventure Combos section appear here instantly.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredBookings.map((b) => {
                const isPending = b.paymentStatus === 'Payment Verification Pending';
                const isConfirmed = b.bookingStatus === 'Booking Confirmed';
                const isRejected = b.bookingStatus === 'Booking Rejected';
                const busy = processingBookingId === b.bookingId;

                return (
                  <div
                    key={b.bookingId}
                    className="rounded-2xl border border-slate-200 p-4 bg-[#F8FAFD] space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#0B2545] text-[#F5B700]">
                            {b.bookingId}
                          </span>
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                              isConfirmed
                                ? 'bg-emerald-100 text-emerald-800'
                                : isRejected
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {b.bookingStatus}
                          </span>
                          <span className="text-xs font-bold text-slate-500">
                            Payment: {b.paymentStatus}
                          </span>
                        </div>
                        <h4 className="font-display font-bold text-base text-[#0B2545]">
                          {b.packageName || b.serviceName}
                        </h4>
                        <p className="text-xs text-slate-600">
                          <strong>{b.customerName}</strong> • {b.mobile} • Date:{' '}
                          <strong>{b.bookingDate}</strong> • Cab Slot:{' '}
                          <strong>{b.preferredTime || '9:00 AM'}</strong> • Guests:{' '}
                          <strong>{b.adults + b.children}</strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 lg:text-right">
                        <div>
                          <p className="text-[11px] text-slate-500">Total / Payable</p>
                          <p className="font-mono-tabular font-extrabold text-base text-[#0B2545]">
                            {formatINR(b.totalAmount)}
                            {b.payableNowAmount !== b.totalAmount && (
                              <span className="text-xs text-orange-700 ml-1.5">
                                (Adv {formatINR(b.payableNowAmount)})
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={buildTelLink(b.mobile)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-[#0B2545] hover:bg-slate-50"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#D99B16]" /> Call
                        </a>
                        <a
                          href={buildWhatsAppLink(
                            b.whatsapp || b.mobile,
                            `Namaste ${b.customerName}, regarding your Riddhi Siddhi Yatra Club booking ${b.bookingId} (${b.packageName || b.serviceName}) on ${b.bookingDate} (${b.preferredTime || 'Tapovan Cab'}).`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebe5d]"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            generateBrandPdf({
                              template: isConfirmed ? 'confirmed_voucher' : 'booking_request',
                              booking: b,
                              settings,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-[#0B2545] hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#0B2545]" /> PDF
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(isPending || !isConfirmed) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveBooking(b)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            Approve &amp; Confirm
                          </button>
                        )}
                        {!isRejected && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setRejectingBookingId(
                                rejectingBookingId === b.bookingId ? null : b.bookingId
                              );
                              setRejectReason('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        )}
                      </div>
                    </div>

                    {rejectingBookingId === b.bookingId && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason for rejection (shown to customer)..."
                          className="flex-1 px-3 py-2 rounded-xl border border-rose-300 bg-white text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRejectBooking(b)}
                          className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 cursor-pointer"
                        >
                          Confirm Rejection
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
