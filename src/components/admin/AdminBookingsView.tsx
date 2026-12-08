import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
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
  PrivateDocumentRecord,
  ServiceItem,
  WebsiteSettings,
} from '../../types/models';
import {
  adminUpdateBookingStatus,
  fetchBookingParticipantsAdmin,
  fetchPrivateDocumentAdmin,
} from '../../lib/firestoreService';
import {
  downloadBookingReceiptPdf,
  exportBookingsCsv,
  exportBookingsReportPdf,
  formatFirestoreDate,
  formatINR,
} from '../../lib/utils';
import { useToast } from '../Toast';

interface AdminBookingsViewProps {
  mode: 'bookings' | 'reports';
  bookings: BookingRecord[];
  payments: PaymentRecord[];
  logs: BookingStatusLog[];
  services: ServiceItem[];
  settings: WebsiteSettings;
  adminEmail: string;
  loading: boolean;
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
  onRefresh,
}: AdminBookingsViewProps) {
  const { notify } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterService, setFilterService] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [reportPreset, setReportPreset] = useState<ReportPreset>('all');

  // Inspector drawer state
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [participants, setParticipants] = useState<ParticipantRecord[]>([]);
  const [loadingParticipants, setLoadingParticipants] = useState(false);
  const [adminNotes, setAdminNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [updating, setUpdating] = useState(false);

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
    const paymentPending = bookings.filter((b) => b.paymentStatus === 'Payment Verification Pending').length;
    const paymentVerified = bookings.filter((b) => b.paymentStatus === 'Payment Verified').length;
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
        if (reportPreset === 'pending_payments' && b.paymentStatus !== 'Payment Verification Pending') return false;
        if (
          reportPreset === 'cancelled' &&
          b.bookingStatus !== 'Booking Cancelled' &&
          b.bookingStatus !== 'Booking Rejected'
        ) {
          return false;
        }
      }

      if (filterService !== 'all' && b.serviceId !== filterService) return false;
      if (filterDate && b.bookingDate !== filterDate) return false;
      if (filterStatus !== 'all' && b.bookingStatus !== filterStatus) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          b.bookingId.toLowerCase().includes(q) ||
          b.customerName.toLowerCase().includes(q) ||
          b.mobile.toLowerCase().includes(q) ||
          b.serviceName.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [bookings, mode, reportPreset, filterService, filterDate, filterStatus, searchQuery, todayStr]);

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
      setViewingDoc(docRecord);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load restricted document.', 'error');
    } finally {
      setLoadingDocId(null);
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
      notify('Please enter a clear explanation in the Rejection / Cancellation Reason field first.', 'error');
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
      notify(`Updated ${selectedBooking.bookingId} -> ${nextBookingStatus}`, 'success');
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

  const selectedPayment = selectedBooking ? paymentByBookingId.get(selectedBooking.bookingId) || null : null;

  return (
    <div className="space-y-8">
      {/* KPI Metrics Grid */}
      {mode === 'bookings' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {[
            { label: 'Total Bookings', value: String(kpis.total), tone: 'text-slate-950' },
            { label: "Today's Bookings", value: String(kpis.todays), tone: 'text-[#0B4F6C]' },
            { label: 'Pending / Review', value: String(kpis.pending), tone: 'text-amber-700' },
            { label: 'Confirmed / Scheduled', value: String(kpis.confirmed), tone: 'text-emerald-700' },
            { label: 'Completed', value: String(kpis.completed), tone: 'text-slate-900' },
            { label: 'Cancelled / Rejected', value: String(kpis.cancelled), tone: 'text-red-700' },
            { label: 'Payment Pending', value: String(kpis.paymentPending), tone: 'text-amber-700' },
            { label: 'Verified Payments', value: String(kpis.paymentVerified), tone: 'text-emerald-700' },
            {
              label: 'Verified Revenue',
              value: formatINR(kpis.verifiedRevenue),
              tone: 'text-[#0B4F6C]',
              span: 'col-span-2 sm:col-span-1 lg:col-span-2',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className={`bg-white border border-slate-200 rounded-xl p-4 ${stat.span || ''}`}
            >
              <span className="block text-xs text-slate-500">{stat.label}</span>
              <span className={`block mt-1.5 font-mono-tabular text-2xl font-semibold ${stat.tone}`}>
                {stat.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Reports Preset Controls */}
      {mode === 'reports' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900">Booking & Revenue Reports</h2>
              <p className="text-xs text-slate-500 mt-1">
                Filter by timeframe, service, or payment verification status and export to CSV or PDF.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => exportBookingsCsv(filteredBookings, reportPreset)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                Export CSV ({filteredBookings.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  exportBookingsReportPdf(filteredBookings, `Report (${reportPreset.replace('_', ' ')})`, settings)
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                Download PDF Report
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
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
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  reportPreset === preset.id
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {serviceWiseBreakdown.length > 0 && (
            <div className="pt-2">
              <h3 className="text-xs font-semibold text-slate-600 mb-3">Service-Wise Summary</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {serviceWiseBreakdown.map((item) => (
                  <div key={item.name} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                    <p className="text-xs font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="font-mono-tabular text-sm text-slate-600 mt-1">
                      {item.count} booking{item.count > 1 ? 's' : ''} ·{' '}
                      <strong className="text-emerald-700">{formatINR(item.verifiedRevenue)}</strong>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Booking ID, customer name, or mobile..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
          />
        </div>
        <div className="lg:col-span-3">
          <select
            value={filterService}
            onChange={(e) => setFilterService(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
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
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
          />
        </div>
        <div className="lg:col-span-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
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

      {/* Bookings Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C]" />
            Loading bookings from Firestore...
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">No bookings match your filters</p>
            <p className="text-xs text-slate-500">
              Customer bookings submitted from the public website will appear here in real time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Booking ID</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Service & Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Booking Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBookings.map((b) => (
                  <tr key={b.bookingId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-[#0B4F6C] whitespace-nowrap">
                      {b.bookingId}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{b.customerName}</p>
                      <p className="font-mono-tabular text-xs text-slate-500">{b.mobile}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{b.serviceName}</p>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {b.bookingDate} · {b.adults + b.children} guest{b.adults + b.children > 1 ? 's' : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular whitespace-nowrap">
                      <p className="font-semibold text-slate-900">
                        {b.totalAmount > 0 ? formatINR(b.totalAmount) : 'Quote'}
                      </p>
                      {b.payableNowAmount !== b.totalAmount && (
                        <p className="text-[11px] text-slate-500">Adv: {formatINR(b.payableNowAmount)}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          b.paymentStatus === 'Payment Verified'
                            ? 'text-emerald-700'
                            : b.paymentStatus === 'Payment Rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {b.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          b.bookingStatus === 'Booking Confirmed' ||
                          b.bookingStatus === 'Service Scheduled' ||
                          b.bookingStatus === 'Service Completed'
                            ? 'text-emerald-700'
                            : b.bookingStatus === 'Booking Cancelled' || b.bookingStatus === 'Booking Rejected'
                              ? 'text-red-700'
                              : 'text-slate-700'
                        }`}
                      >
                        {b.bookingStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void openInspector(b)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B4F6C] border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Logs Section in Reports Tab */}
      {mode === 'reports' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0B4F6C]" />
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Admin & Booking Audit Trail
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
                      <td className="py-2 pr-4 font-mono-tabular font-semibold text-[#0B4F6C] whitespace-nowrap">
                        {log.bookingId}
                      </td>
                      <td className="py-2 pr-4 text-slate-700">{log.actionType}</td>
                      <td className="py-2 pr-4 font-medium text-slate-900">{log.newStatus}</td>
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

      {/* Booking Detail & Verification Drawer */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto border border-slate-200 shadow-2xl">
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="font-mono-tabular text-xs font-semibold text-[#0B4F6C]">
                  {selectedBooking.bookingId}
                </p>
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  {selectedBooking.customerName} — {selectedBooking.serviceName}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadBookingReceiptPdf(selectedBooking, settings)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Receipt PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBooking(null)}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Customer & Trip Overview */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
                  <h4 className="font-semibold text-slate-900">Trip & Contact Details</h4>
                  <p>
                    <span className="text-slate-500">Mobile:</span>{' '}
                    <span className="font-mono-tabular font-medium">{selectedBooking.mobile}</span>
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
                    <span className="text-slate-500">Package:</span> {selectedBooking.packageName || 'Standard'}
                  </p>
                  <p>
                    <span className="text-slate-500">Date:</span>{' '}
                    <span className="font-mono-tabular">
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
                      <span className="text-slate-500">Emergency Contact:</span> {selectedBooking.emergencyContact}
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
                      <span className="text-slate-500">Requirements:</span> {selectedBooking.specialRequirements}
                    </p>
                  )}
                  {selectedBooking.additionalNotes && (
                    <p>
                      <span className="text-slate-500">Notes:</span> {selectedBooking.additionalNotes}
                    </p>
                  )}
                </div>

                {/* Payment Verification Details */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-sm">
                  <h4 className="font-semibold text-slate-900">Payment Verification</h4>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Subtotal</span>
                      <span className="font-mono-tabular">{formatINR(selectedBooking.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Additional Charges</span>
                      <span className="font-mono-tabular">{formatINR(selectedBooking.additionalCharges)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Discount ({selectedBooking.offerCode || 'None'})</span>
                      <span className="font-mono-tabular">- {formatINR(selectedBooking.discountAmount)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-1.5">
                      <span>Total Amount</span>
                      <span className="font-mono-tabular">{formatINR(selectedBooking.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-[#0B4F6C]">
                      <span>Payable ({selectedBooking.paymentOption})</span>
                      <span className="font-mono-tabular">{formatINR(selectedBooking.payableNowAmount)}</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200 space-y-1.5 text-xs">
                    <p>
                      <span className="text-slate-500">Payment Status:</span>{' '}
                      <strong className="text-slate-900">{selectedBooking.paymentStatus}</strong>
                    </p>
                    <p>
                      <span className="text-slate-500">UTR / Reference:</span>{' '}
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {selectedPayment?.utrNumber || 'Not provided'}
                      </span>
                    </p>
                    {selectedPayment?.verifiedBy && (
                      <p>
                        <span className="text-slate-500">Verified By:</span> {selectedPayment.verifiedBy}
                      </p>
                    )}
                    {selectedPayment?.screenshotDocId && (
                      <button
                        type="button"
                        onClick={() => void openPrivateDoc(selectedPayment.screenshotDocId)}
                        className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B4F6C] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        {loadingDocId === selectedPayment.screenshotDocId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        View Payment Screenshot
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Participants & Restricted ID Documents */}
              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-slate-900">
                  Participants & Restricted Identity Documents ({participants.length})
                </h4>
                {loadingParticipants ? (
                  <div className="text-xs text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading participants...
                  </div>
                ) : participants.length === 0 ? (
                  <p className="text-xs text-slate-500">No participant sub-records found.</p>
                ) : (
                  <div className="space-y-2.5">
                    {participants.map((p, idx) => (
                      <div
                        key={p.id}
                        className="p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {idx + 1}. {p.fullName} (Age {p.age}
                            {p.gender ? `, ${p.gender}` : ''})
                          </p>
                          <p className="text-slate-600 mt-0.5">
                            {p.idType ? `${p.idType}${p.idNumber ? `: ${p.idNumber}` : ''}` : 'No ID type recorded'}
                            {p.mobile ? ` · ${p.mobile}` : ''}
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
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-[#0B4F6C] bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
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

              {/* Admin Notes & Status Controls */}
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Internal Admin Notes (Not visible to customer)
                    </label>
                    <textarea
                      rows={2}
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      placeholder="Assigned guide, vehicle number, PNR notes..."
                      maxLength={2000}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Customer-Visible Rejection / Cancellation Reason
                    </label>
                    <textarea
                      rows={2}
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Required only if rejecting payment or cancelling booking"
                      maxLength={500}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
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
                        'payment_verified',
                        'UPI payment manually verified against bank statement.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Verify Payment
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Booking Confirmed',
                        selectedBooking.paymentStatus === 'Payment Verified'
                          ? 'Payment Verified'
                          : 'Payment Verified',
                        'booking_confirmed',
                        'Payment verified and booking officially confirmed.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Confirm Booking
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Service Scheduled',
                        selectedBooking.paymentStatus,
                        'service_scheduled',
                        'Guide/vehicle assigned and service scheduled.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                  >
                    Mark Completed
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() =>
                      void applyStatusUpdate(
                        'Booking Rejected',
                        'Payment Rejected',
                        'payment_rejected',
                        rejectionReason || 'Payment could not be verified.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject Payment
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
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
          className="fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setViewingDoc(null)}
        >
          <div
            className="bg-white rounded-xl max-w-3xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-900">{viewingDoc.fileName}</p>
                <p className="text-[11px] text-slate-500">
                  Restricted Admin View · {viewingDoc.category} · {viewingDoc.bookingId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingDoc(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-900 flex items-center justify-center max-h-[75vh] overflow-auto">
              {viewingDoc.mimeType === 'application/pdf' && viewingDoc.dataUrl ? (
                <iframe
                  src={viewingDoc.dataUrl}
                  title={viewingDoc.fileName}
                  className="w-full h-[65vh] bg-white rounded"
                />
              ) : viewingDoc.dataUrl ? (
                <img
                  src={viewingDoc.dataUrl}
                  alt={viewingDoc.fileName}
                  className="max-h-[68vh] w-auto object-contain rounded"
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
