import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BookingRecord,
  BookingStatus,
  BookingStatusLog,
  ParticipantRecord,
  PaymentRecord,
  PaymentStatus,
  PdfTemplateType,
  PrivateDocumentRecord,
  ServiceItem,
  WebsiteSettings,
} from '../../types/models';
import {
  adminUpdateBookingStatus,
  fetchBookingParticipantsAdmin,
  fetchPrivateDocumentAdmin,
} from '../../lib/firestoreService';
import { getPrivateDocumentDownloadUrlAdmin } from '../../lib/firebase';
import {
  exportBookingsCsv,
  exportBookingsReportPdf,
  formatFirestoreDate,
  formatINR,
} from '../../lib/utils';
import { generateBrandPdf, PDF_TEMPLATE_OPTIONS } from '../../lib/pdfTemplates';
import { useToast } from '../Toast';

const TRAVEL_REQUEST_SERVICE_IDS = new Set([
  'train-ticket',
  'flight-ticket',
  'bus-ticket',
  'local-guide',
  'local-travel',
]);

interface AdminBookingsViewProps {
  mode: 'bookings' | 'reports' | 'travel_requests';
  bookings: BookingRecord[];
  payments: PaymentRecord[];
  logs: BookingStatusLog[];
  services: ServiceItem[];
  settings: WebsiteSettings;
  adminEmail: string;
  loading: boolean;
  filterPresetRequest?: { status: string; tick: number };
  onRefresh: () => Promise<void>;
}

type ReportPreset =
  | 'all'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'verified_payments'
  | 'pending_payments'
  | 'cancelled';

export function AdminBookingsView({
  mode,
  bookings,
  payments,
  logs,
  services,
  settings,
  adminEmail,
  loading,
  filterPresetRequest,
  onRefresh,
}: AdminBookingsViewProps) {
  const { notify } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterService, setFilterService] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [reportPreset, setReportPreset] = useState<ReportPreset>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 15;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, filterDate, filterService, filterStatus, reportPreset, mode]);

  useEffect(() => {
    if (filterPresetRequest && filterPresetRequest.tick > 0) {
      setFilterStatus(filterPresetRequest.status);
    }
  }, [filterPresetRequest]);

  // Inspector drawer state
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [participants, setParticipants] = useState<ParticipantRecord[]>([]);
  const [loadingParticipants, setLoadingParticipants] = useState(false);
  const [adminNotes, setAdminNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [updating, setUpdating] = useState(false);
  const [quickApprovingId, setQuickApprovingId] = useState<string | null>(null);
  const [selectedPdfTemplate, setSelectedPdfTemplate] = useState<PdfTemplateType>('confirmed_voucher');

  // Restricted document viewer modal
  const [viewingDoc, setViewingDoc] = useState<PrivateDocumentRecord | null>(null);
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);

  const kpis = useMemo(() => {
    const todays = bookings.filter((b) => b.bookingDate === todayStr).length;
    const pending = bookings.filter(
      (b) => b.bookingStatus === 'Booking Submitted' || b.bookingStatus === 'Payment Verification Pending'
    ).length;
    const confirmed = bookings.filter(
      (b) => b.bookingStatus === 'Booking Confirmed' || b.bookingStatus === 'Service Scheduled'
    ).length;
    const completed = bookings.filter((b) => b.bookingStatus === 'Service Completed').length;
    const cancelled = bookings.filter(
      (b) => b.bookingStatus === 'Booking Cancelled' || b.bookingStatus === 'Booking Rejected'
    ).length;
    const paymentPending = bookings.filter(
      (b) => b.paymentStatus === 'Payment Verification Pending'
    ).length;
    const paymentVerified = bookings.filter((b) => b.paymentStatus === 'Payment Verified').length;
    const paymentRejected = bookings.filter((b) => b.paymentStatus === 'Payment Rejected').length;
    const verifiedRevenue = bookings
      .filter((b) => b.paymentStatus === 'Payment Verified')
      .reduce((sum, b) => sum + (b.payableNowAmount || 0), 0);

    return {
      total: bookings.length,
      todays,
      pending,
      confirmed,
      completed,
      cancelled,
      paymentPending,
      paymentVerified,
      paymentRejected,
      verifiedRevenue,
    };
  }, [bookings, todayStr]);

  const paymentByBookingId = useMemo(() => {
    const map = new Map<string, PaymentRecord>();
    for (const p of payments) {
      map.set(p.bookingId, p);
    }
    return map;
  }, [payments]);

  const filteredBookings = useMemo(() => {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7);

    return bookings.filter((b) => {
      if (mode === 'reports') {
        if (reportPreset === 'daily' && b.bookingDate !== todayStr) return false;
        if (reportPreset === 'weekly' && b.bookingDate < weekAgo) return false;
        if (reportPreset === 'monthly' && !b.bookingDate.startsWith(monthPrefix)) return false;
        if (reportPreset === 'verified_payments' && b.paymentStatus !== 'Payment Verified') return false;
        if (reportPreset === 'pending_payments' && b.paymentStatus !== 'Payment Verification Pending')
          return false;
        if (
          reportPreset === 'cancelled' &&
          b.bookingStatus !== 'Booking Cancelled' &&
          b.bookingStatus !== 'Booking Rejected'
        ) {
          return false;
        }
      }

      if (mode === 'travel_requests') {
        const svc = services.find((s) => s.id === b.serviceId);
        const isTravel =
          TRAVEL_REQUEST_SERVICE_IDS.has(b.serviceId) ||
          svc?.category === 'transport' ||
          /train|flight|bus|guide|travel/i.test(b.serviceName);
        if (!isTravel) return false;
      }

      if (filterService !== 'all' && b.serviceId !== filterService) return false;
      if (filterDate && b.bookingDate !== filterDate) return false;
      if (filterStatus !== 'all') {
        if (
          filterStatus === 'Payment Verification Pending' &&
          b.paymentStatus !== 'Payment Verification Pending' &&
          b.bookingStatus !== 'Payment Verification Pending'
        ) {
          return false;
        } else if (
          filterStatus !== 'Payment Verification Pending' &&
          b.bookingStatus !== filterStatus
        ) {
          return false;
        }
      }

      if (debouncedSearch.trim()) {
        const q = debouncedSearch.trim().toLowerCase();
        const match =
          b.bookingId.toLowerCase().includes(q) ||
          b.customerName.toLowerCase().includes(q) ||
          b.mobile.toLowerCase().includes(q) ||
          b.serviceName.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [bookings, mode, reportPreset, filterService, filterDate, filterStatus, debouncedSearch, todayStr, services]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedBookings = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredBookings.slice(start, start + PAGE_SIZE);
  }, [filteredBookings, safePage]);

  const serviceWiseBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; count: number; verifiedRevenue: number }>();
    for (const b of filteredBookings) {
      const existing = map.get(b.serviceId) || { name: b.serviceName, count: 0, verifiedRevenue: 0 };
      existing.count += 1;
      if (b.paymentStatus === 'Payment Verified') {
        existing.verifiedRevenue += b.payableNowAmount || 0;
      }
      map.set(b.serviceId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredBookings]);

  const maxServiceCount = Math.max(1, ...serviceWiseBreakdown.map((s) => s.count));

  const openInspector = async (booking: BookingRecord) => {
    setSelectedBooking(booking);
    setAdminNotes(booking.adminNotes || '');
    setRejectionReason(booking.rejectionReason || '');
    setParticipants([]);
    setLoadingParticipants(true);
    try {
      const parts = await fetchBookingParticipantsAdmin(booking.bookingId);
      setParticipants(parts);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load participants.', 'error');
    } finally {
      setLoadingParticipants(false);
    }
  };

  const openPrivateDoc = async (docId?: string) => {
    if (!docId) return;
    setLoadingDocId(docId);
    try {
      const docRecord = await fetchPrivateDocumentAdmin(docId);
      if (!docRecord) {
        notify('Document record not found.', 'error');
        return;
      }
      if (!docRecord.dataUrl && docRecord.storagePath) {
        const signedUrl = await getPrivateDocumentDownloadUrlAdmin(docRecord.storagePath);
        setViewingDoc({ ...docRecord, dataUrl: signedUrl });
      } else {
        setViewingDoc(docRecord);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load restricted document.', 'error');
    } finally {
      setLoadingDocId(null);
    }
  };

  const handleQuickApprovePayment = async (booking: BookingRecord) => {
    setQuickApprovingId(booking.bookingId);
    try {
      const payment = paymentByBookingId.get(booking.bookingId) || null;
      await adminUpdateBookingStatus({
        booking,
        payment,
        newBookingStatus: 'Booking Confirmed',
        newPaymentStatus: 'Payment Verified',
        adminNotes: booking.adminNotes || '',
        rejectionReason: '',
        actionType: 'payment_approved',
        actorEmail: adminEmail,
        logNote: 'Admin verified UPI payment in bank account and approved payment.',
      });
      notify(`Payment Verified & Confirmed for ${booking.bookingId}`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to approve payment.', 'error');
    } finally {
      setQuickApprovingId(null);
    }
  };

  const applyStatusUpdate = async (
    nextBookingStatus: BookingStatus,
    nextPaymentStatus: PaymentStatus,
    actionType: string,
    logNote: string
  ) => {
    if (!selectedBooking) return;
    if (
      (nextBookingStatus === 'Booking Rejected' ||
        nextBookingStatus === 'Booking Cancelled' ||
        nextPaymentStatus === 'Payment Rejected') &&
      !rejectionReason.trim()
    ) {
      notify(
        'Please enter a clear explanation in the Rejection / Cancellation Reason field first.',
        'error'
      );
      return;
    }

    setUpdating(true);
    try {
      const payment = paymentByBookingId.get(selectedBooking.bookingId) || null;
      await adminUpdateBookingStatus({
        booking: selectedBooking,
        payment,
        newBookingStatus: nextBookingStatus,
        newPaymentStatus: nextPaymentStatus,
        adminNotes,
        rejectionReason,
        actionType,
        actorEmail: adminEmail,
        logNote,
      });
      notify(`Updated ${selectedBooking.bookingId} → ${nextBookingStatus}`, 'success');
      await onRefresh();
      setSelectedBooking((prev) =>
        prev
          ? {
              ...prev,
              bookingStatus: nextBookingStatus,
              paymentStatus: nextPaymentStatus,
              adminNotes,
              rejectionReason,
            }
          : null
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update booking.', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const selectedPayment = selectedBooking
    ? paymentByBookingId.get(selectedBooking.bookingId) || null
    : null;
  const selectedServiceObj = selectedBooking
    ? services.find((s) => s.id === selectedBooking.serviceId) || null
    : null;

  const totalPaymentsChart = Math.max(1, kpis.paymentVerified + kpis.paymentPending + kpis.paymentRejected);
  const verifiedPct = Math.round((kpis.paymentVerified / totalPaymentsChart) * 100);
  const pendingPct = Math.round((kpis.paymentPending / totalPaymentsChart) * 100);
  const rejectedPct = Math.max(0, 100 - verifiedPct - pendingPct);

  return (
    <div className="space-y-6">
      {/* KPI Metrics Grid & Visual Dashboard Charts */}
      {mode === 'bookings' && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            {[
              { label: 'Total Bookings', value: String(kpis.total), tone: 'text-[#0B2545]' },
              { label: "Today's Bookings", value: String(kpis.todays), tone: 'text-[#134074]' },
              { label: 'Payment Pending', value: String(kpis.paymentPending), tone: 'text-amber-700' },
              { label: 'Verified Payments', value: String(kpis.paymentVerified), tone: 'text-emerald-700' },
              {
                label: 'Verified Revenue',
                value: formatINR(kpis.verifiedRevenue),
                tone: 'text-[#0B2545]',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs"
              >
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {stat.label}
                </span>
                <span className={`block mt-1.5 font-mono-tabular text-2xl font-extrabold ${stat.tone}`}>
                  {stat.value}
                </span>
              </div>
            ))}
          </div>

          {/* Clean Visual Analytics Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#0B2545] flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#D99B16]" />
                  <span>Bookings by Service</span>
                </h3>
                <span className="text-xs text-slate-500 tabular-nums">
                  {filteredBookings.length} records
                </span>
              </div>
              {serviceWiseBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  Bookings chart will populate automatically as customers book services.
                </p>
              ) : (
                <div className="space-y-3">
                  {serviceWiseBreakdown.slice(0, 6).map((row) => {
                    const widthPct = Math.max(8, Math.round((row.count / maxServiceCount) * 100));
                    return (
                      <div key={row.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#0B2545] truncate pr-2">{row.name}</span>
                          <span className="font-mono-tabular text-slate-600 shrink-0">
                            <strong className="text-[#0B2545]">{row.count}</strong> •{' '}
                            <span className="text-emerald-700 font-semibold">
                              {formatINR(row.verifiedRevenue)}
                            </span>
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-[#EFF6FF] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#0B2545] to-[#D99B16]"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#0B2545]">
                  Payment Verification Breakdown
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manual UPI approval ratio across all bookings
                </p>

                <div className="mt-4 h-4 w-full rounded-full bg-slate-100 overflow-hidden flex">
                  {kpis.paymentVerified > 0 && (
                    <div className="bg-emerald-600 h-full" style={{ width: `${verifiedPct}%` }} />
                  )}
                  {kpis.paymentPending > 0 && (
                    <div className="bg-[#F5B700] h-full" style={{ width: `${pendingPct}%` }} />
                  )}
                  {kpis.paymentRejected > 0 && (
                    <div className="bg-rose-500 h-full" style={{ width: `${rejectedPct}%` }} />
                  )}
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <p className="text-[11px] font-bold text-emerald-800">Verified</p>
                    <p className="font-mono-tabular text-lg font-extrabold text-emerald-900">
                      {kpis.paymentVerified}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-[11px] font-bold text-amber-800">Pending</p>
                    <p className="font-mono-tabular text-lg font-extrabold text-amber-900">
                      {kpis.paymentPending}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                    <p className="text-[11px] font-bold text-rose-800">Rejected</p>
                    <p className="font-mono-tabular text-lg font-extrabold text-rose-900">
                      {kpis.paymentRejected}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                <span>Confirmed / Scheduled: <strong className="text-[#0B2545] tabular-nums">{kpis.confirmed}</strong></span>
                <span>Completed: <strong className="text-emerald-700 tabular-nums">{kpis.completed}</strong></span>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Reports Preset Controls */}
      {mode === 'reports' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-2xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0B2545]">
                Booking &amp; Revenue Reports
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Filter by timeframe, service, or payment verification status and export to CSV or PDF.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => exportBookingsCsv(filteredBookings, reportPreset)}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-[#0B2545] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                Export CSV ({filteredBookings.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  exportBookingsReportPdf(
                    filteredBookings,
                    `Report (${reportPreset.replace('_', ' ')})`,
                    settings
                  )
                }
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0B2545] rounded-xl hover:bg-[#134074] cursor-pointer"
              >
                <FileText className="w-4 h-4 text-[#F5B700]" />
                Download PDF Report
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { id: 'all', label: 'All Bookings' },
                { id: 'daily', label: 'Daily (Today)' },
                { id: 'weekly', label: 'Last 7 Days' },
                { id: 'monthly', label: 'This Month' },
                { id: 'verified_payments', label: 'Verified Payments' },
                { id: 'pending_payments', label: 'Pending Payments' },
                { id: 'cancelled', label: 'Cancelled / Rejected' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setReportPreset(preset.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  reportPreset === preset.id
                    ? 'bg-[#0B2545] text-[#F5B700] shadow-xs'
                    : 'text-slate-600 hover:text-[#0B2545]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 shadow-2xs">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Booking ID, customer name, or mobile..."
            className="w-full min-h-[42px] pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
          />
        </div>
        <div className="lg:col-span-3">
          <select
            value={filterService}
            onChange={(e) => setFilterService(e.target.value)}
            className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#0B2545]"
          >
            <option value="all">All Services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
          />
        </div>
        <div className="lg:col-span-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#0B2545]"
          >
            <option value="all">All Statuses</option>
            <option value="Payment Verification Pending">Payment Pending</option>
            <option value="Payment Verified">Payment Verified</option>
            <option value="Booking Confirmed">Confirmed</option>
            <option value="Service Scheduled">Scheduled</option>
            <option value="Service Completed">Completed</option>
            <option value="Booking Cancelled">Cancelled</option>
            <option value="Booking Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Bookings Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0B2545]" />
            Loading live bookings from Firestore...
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-bold text-[#0B2545]">No bookings match your filters</p>
            <p className="text-xs text-slate-500">
              Customer bookings and "I HAVE PAID" verification requests will appear here immediately.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#EFF6FF] text-xs font-bold text-[#0B2545]">
                  <th className="py-3.5 px-4">Booking ID</th>
                  <th className="py-3.5 px-4">Customer</th>
                  <th className="py-3.5 px-4">Service &amp; Date</th>
                  <th className="py-3.5 px-4 text-right">Amount</th>
                  <th className="py-3.5 px-4">Payment Status</th>
                  <th className="py-3.5 px-4">Booking Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedBookings.map((b) => {
                  const isPendingPayment = b.paymentStatus === 'Payment Verification Pending';
                  return (
                    <tr key={b.bookingId} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3.5 px-4 font-mono-tabular text-xs font-bold text-[#0B2545] whitespace-nowrap">
                        {b.bookingId}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-[#0B2545]">{b.customerName}</p>
                        <p className="font-mono-tabular text-xs text-slate-500">{b.mobile}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-900">{b.serviceName}</p>
                        <p className="font-mono-tabular text-xs text-slate-500">
                          {b.bookingDate} • {b.adults + b.children} guest
                          {b.adults + b.children > 1 ? 's' : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                        <p className="font-bold text-[#0B2545]">
                          {b.totalAmount > 0 ? formatINR(b.totalAmount) : 'Quote'}
                        </p>
                        {b.payableNowAmount !== b.totalAmount && (
                          <p className="text-[11px] text-slate-500">
                            Adv: {formatINR(b.payableNowAmount)}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            b.paymentStatus === 'Payment Verified'
                              ? 'text-emerald-700'
                              : b.paymentStatus === 'Payment Rejected'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {b.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            b.bookingStatus === 'Booking Confirmed' ||
                            b.bookingStatus === 'Service Scheduled' ||
                            b.bookingStatus === 'Service Completed'
                              ? 'text-emerald-700'
                              : b.bookingStatus === 'Booking Cancelled' ||
                                b.bookingStatus === 'Booking Rejected'
                              ? 'text-rose-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {b.bookingStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isPendingPayment && (
                            <button
                              type="button"
                              disabled={quickApprovingId === b.bookingId}
                              onClick={() => void handleQuickApprovePayment(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                            >
                              {quickApprovingId === b.bookingId ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              Approve
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void openInspector(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[#0B2545] border border-slate-200 rounded-lg hover:bg-[#EFF6FF] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {filteredBookings.length > PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-slate-200 bg-[#F8FAFD] flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-600 font-medium tabular-nums">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filteredBookings.length)} of{' '}
                  {filteredBookings.length} bookings
                </span>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-[#0B2545] disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                  >
                    Previous
                  </button>
                  <span className="font-bold text-[#0B2545] tabular-nums px-1">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-[#0B2545] disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Audit Logs Section in Reports Tab */}
      {mode === 'reports' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-2xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#D99B16]" />
            <h3 className="font-display text-lg font-bold text-[#0B2545]">
              Admin &amp; Booking Audit Trail
            </h3>
          </div>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-500">No audit entries logged yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4">Time</th>
                    <th className="py-2 pr-4">Booking ID</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">New Status</th>
                    <th className="py-2 pr-4">Actor</th>
                    <th className="py-2">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.slice(0, 40).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-4 font-mono-tabular text-slate-500 whitespace-nowrap">
                        {formatFirestoreDate(log.createdAt)}
                      </td>
                      <td className="py-2 pr-4 font-mono-tabular font-bold text-[#0B2545] whitespace-nowrap">
                        {log.bookingId}
                      </td>
                      <td className="py-2 pr-4 text-slate-700">{log.actionType}</td>
                      <td className="py-2 pr-4 font-semibold text-slate-900">{log.newStatus}</td>
                      <td className="py-2 pr-4 text-slate-600">{log.actorEmail}</td>
                      <td className="py-2 text-slate-600">{log.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Booking Detail & Manual Verification Modal */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 bg-[#071B33]/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto border border-slate-200 shadow-2xl">
            <div className="sticky top-0 z-10 bg-[#0B2545] text-white px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="font-mono-tabular text-xs font-bold text-[#F5B700]">
                  {selectedBooking.bookingId}
                </p>
                <h3 className="font-display text-lg sm:text-xl font-bold">
                  {selectedBooking.customerName} — {selectedBooking.serviceName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-6">
              {/* Customer & Payment Overview */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="p-4 rounded-2xl bg-[#F4F8FC] border border-blue-100 space-y-2 text-sm">
                  <h4 className="font-display font-bold text-[#0B2545]">Trip &amp; Contact Details</h4>
                  <p>
                    <span className="text-slate-500">Mobile:</span>{' '}
                    <span className="font-mono-tabular font-bold text-[#0B2545]">
                      {selectedBooking.mobile}
                    </span>
                  </p>
                  {selectedBooking.whatsapp && (
                    <p>
                      <span className="text-slate-500">WhatsApp:</span>{' '}
                      <span className="font-mono-tabular">{selectedBooking.whatsapp}</span>
                    </p>
                  )}
                  {selectedBooking.email && (
                    <p>
                      <span className="text-slate-500">Email:</span> {selectedBooking.email}
                    </p>
                  )}
                  <p>
                    <span className="text-slate-500">Package:</span>{' '}
                    {selectedBooking.packageName || 'Standard'}
                  </p>
                  <p>
                    <span className="text-slate-500">Date:</span>{' '}
                    <span className="font-mono-tabular font-semibold">
                      {selectedBooking.bookingDate}
                      {selectedBooking.endDate ? ` to ${selectedBooking.endDate}` : ''}
                    </span>
                    {selectedBooking.preferredTime ? ` (${selectedBooking.preferredTime})` : ''}
                  </p>
                  {selectedBooking.pickupLocation && (
                    <p>
                      <span className="text-slate-500">Pickup:</span> {selectedBooking.pickupLocation}
                    </p>
                  )}
                  {selectedBooking.scootyModel && (
                    <p>
                      <span className="text-slate-500">Scooty:</span> {selectedBooking.scootyModel} (
                      {selectedBooking.rentalDays}d)
                    </p>
                  )}
                  {selectedBooking.emergencyContact && (
                    <p>
                      <span className="text-slate-500">Emergency Contact:</span>{' '}
                      {selectedBooking.emergencyContact}
                    </p>
                  )}
                  {selectedBooking.travelFrom && (
                    <p>
                      <span className="text-slate-500">Route:</span> {selectedBooking.travelFrom} →{' '}
                      {selectedBooking.travelTo} ({selectedBooking.travelClass || 'Any class'})
                    </p>
                  )}
                  {selectedBooking.specialRequirements && (
                    <p>
                      <span className="text-slate-500">Requirements:</span>{' '}
                      {selectedBooking.specialRequirements}
                    </p>
                  )}
                  {selectedBooking.additionalNotes && (
                    <p>
                      <span className="text-slate-500">Notes:</span> {selectedBooking.additionalNotes}
                    </p>
                  )}
                </div>

                <div className="p-4 rounded-2xl bg-[#F4F8FC] border border-blue-100 space-y-2.5 text-sm">
                  <h4 className="font-display font-bold text-[#0B2545]">Manual Payment Verification</h4>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Subtotal</span>
                      <span className="font-mono-tabular">{formatINR(selectedBooking.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Additional Charges</span>
                      <span className="font-mono-tabular">
                        {formatINR(selectedBooking.additionalCharges)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        Discount ({selectedBooking.offerCode || 'None'})
                      </span>
                      <span className="font-mono-tabular">
                        − {formatINR(selectedBooking.discountAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-[#0B2545] border-t border-blue-200 pt-1.5">
                      <span>Total Amount</span>
                      <span className="font-mono-tabular">
                        {formatINR(selectedBooking.totalAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between font-extrabold text-[#0B2545] text-sm">
                      <span>Payable ({selectedBooking.paymentOption})</span>
                      <span className="font-mono-tabular">
                        {formatINR(selectedBooking.payableNowAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-blue-200 space-y-1.5 text-xs">
                    <p>
                      <span className="text-slate-500">Payment Status:</span>{' '}
                      <strong
                        className={
                          selectedBooking.paymentStatus === 'Payment Verified'
                            ? 'text-emerald-700'
                            : selectedBooking.paymentStatus === 'Payment Rejected'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }
                      >
                        {selectedBooking.paymentStatus}
                      </strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Confirmation Request:</span>{' '}
                      <strong className="text-[#0B2545]">
                        {selectedPayment?.confirmationMethod === 'i_have_paid_button'
                          ? 'Customer clicked "I HAVE PAID"'
                          : selectedPayment?.confirmationMethod === 'inquiry_request'
                          ? 'Booking inquiry / quote request'
                          : selectedPayment?.utrNumber
                          ? `Legacy UTR: ${selectedPayment.utrNumber}`
                          : 'Submitted via booking checkout'}
                      </strong>
                    </p>
                    {selectedPayment?.verifiedBy && (
                      <p>
                        <span className="text-slate-500">Verified By:</span>{' '}
                        {selectedPayment.verifiedBy}
                      </p>
                    )}
                    {selectedPayment?.screenshotDocId && (
                      <button
                        type="button"
                        onClick={() => void openPrivateDoc(selectedPayment.screenshotDocId)}
                        className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0B2545] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View Legacy Attachment
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 5-Template Brand PDF Export Bar (with full participant table!) */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-bold text-[#0B2545] flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#D99B16]" />
                    <span>Export 5 Colourful Brand PDF Templates</span>
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Includes all {participants.length} participant(s) &amp; Owner signature
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedPdfTemplate}
                    onChange={(e) => setSelectedPdfTemplate(e.target.value as PdfTemplateType)}
                    className="flex-1 min-w-[200px] min-h-[40px] px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white text-[#0B2545]"
                  >
                    {PDF_TEMPLATE_OPTIONS.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      generateBrandPdf({
                        template: selectedPdfTemplate,
                        booking: selectedBooking,
                        settings,
                        service: selectedServiceObj,
                        participants,
                        mode: 'download',
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0B2545] rounded-xl hover:bg-[#134074] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                    Download PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      generateBrandPdf({
                        template: selectedPdfTemplate,
                        booking: selectedBooking,
                        settings,
                        service: selectedServiceObj,
                        participants,
                        mode: 'print',
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold text-[#0B2545] border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                </div>
              </div>

              {/* Participants & Restricted ID Documents */}
              <div className="space-y-3">
                <h4 className="font-display text-sm font-bold text-[#0B2545]">
                  Participants &amp; Private Identity Documents ({participants.length})
                </h4>
                {loadingParticipants ? (
                  <div className="text-xs text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading participants...
                  </div>
                ) : participants.length === 0 ? (
                  <p className="text-xs text-slate-500">No participant sub-records found.</p>
                ) : (
                  <div className="space-y-2">
                    {participants.map((p, idx) => (
                      <div
                        key={p.id}
                        className="p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#0B2545]">
                            {idx + 1}. {p.fullName} (Age {p.age}
                            {p.gender ? `, ${p.gender}` : ''})
                          </p>
                          <p className="text-slate-600 mt-0.5">
                            {p.idType
                              ? `${p.idType}${p.idNumber ? `: ${p.idNumber}` : ''}`
                              : 'No ID type recorded'}
                            {p.mobile ? ` • ${p.mobile}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {[
                            { label: 'Driving Licence', docId: p.drivingLicenceDocId },
                            { label: 'ID Front', docId: p.idFrontDocId },
                            { label: 'ID Back', docId: p.idBackDocId },
                            { label: 'Photo', docId: p.photoDocId },
                          ]
                            .filter((d) => Boolean(d.docId))
                            .map((d) => (
                              <button
                                key={d.label}
                                type="button"
                                onClick={() => void openPrivateDoc(d.docId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-bold text-[#0B2545] bg-[#EFF6FF] border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                              >
                                {loadingDocId === d.docId ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )}
                                {d.label}
                              </button>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Admin Notes & Approve/Reject Controls */}
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Internal Admin Notes (Private)
                    </label>
                    <textarea
                      rows={2}
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      placeholder="Assigned guide, raft batch, scooty plate number, PNR notes..."
                      maxLength={2000}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Customer-Visible Rejection / Cancellation Reason
                    </label>
                    <textarea
                      rows={2}
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Required when rejecting payment or cancelling booking"
                      maxLength={500}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Payment Verified',
                        'Payment Verified',
                        'payment_approved',
                        'Admin verified UPI credit in bank account — Payment Verified.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 disabled:opacity-50 cursor-pointer shadow-xs"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve Payment
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Booking Confirmed',
                        'Payment Verified',
                        'booking_confirmed',
                        'Payment verified manually and booking officially confirmed.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#ffca2c] disabled:opacity-50 cursor-pointer shadow-xs"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Approve &amp; Confirm Booking
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Booking Rejected',
                        'Payment Rejected',
                        'payment_rejected',
                        rejectionReason || 'Payment not received in bank/UPI account.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject Payment
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Service Scheduled',
                        selectedBooking.paymentStatus,
                        'service_scheduled',
                        'Guide / vehicle assigned and service scheduled.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-xl hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Mark Scheduled
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Service Completed',
                        selectedBooking.paymentStatus,
                        'service_completed',
                        'Experience completed successfully.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-xl hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                  >
                    Mark Completed
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Booking Cancelled',
                        selectedBooking.paymentStatus,
                        'booking_cancelled',
                        rejectionReason || 'Booking cancelled by admin.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    Cancel Booking
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Restricted Private Document Lightbox */}
      {viewingDoc && (
        <div
          className="fixed inset-0 z-[60] bg-[#071B33]/85 flex items-center justify-center p-4"
          onClick={() => setViewingDoc(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-[#0B2545]">{viewingDoc.fileName}</p>
                <p className="text-[11px] text-slate-500">
                  Restricted Admin View • {viewingDoc.category} • {viewingDoc.bookingId}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {viewingDoc.dataUrl && (
                  <a
                    href={viewingDoc.dataUrl}
                    download={viewingDoc.fileName}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F5B700] text-[#0B2545] text-xs font-bold hover:bg-[#ffca2c]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setViewingDoc(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-[#071B33] flex items-center justify-center max-h-[75vh] overflow-auto">
              {viewingDoc.mimeType === 'application/pdf' && viewingDoc.dataUrl ? (
                <iframe
                  src={viewingDoc.dataUrl}
                  title={viewingDoc.fileName}
                  className="w-full h-[65vh] bg-white rounded-lg"
                />
              ) : viewingDoc.dataUrl ? (
                <img
                  src={viewingDoc.dataUrl}
                  alt={viewingDoc.fileName}
                  className="max-h-[68vh] w-auto object-contain rounded-lg"
                />
              ) : (
                <p className="text-xs text-slate-300">Document preview unavailable.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
