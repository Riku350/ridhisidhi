import React, { useMemo, useState } from 'react';
import {
  BedDouble,
  BellRing,
  Bike,
  CheckCircle2,
  Compass,
  Loader2,
  Phone,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  BookingRecord,
  PaymentRecord,
  RentalBookingRecord,
  RoomBookingRecord,
} from '../../types/models';
import { adminUpdateBookingStatus } from '../../lib/firestoreService';
import { adminUpdateRoomBooking } from '../../lib/roomService';
import { adminUpdateRentalBooking } from '../../lib/bikeRentalService';
import { formatINR } from '../../lib/utils';
import { useToast } from '../Toast';

interface AdminPaymentVerificationViewProps {
  bookings: BookingRecord[];
  payments: PaymentRecord[];
  roomBookings: RoomBookingRecord[];
  rentalBookings: RentalBookingRecord[];
  adminEmail: string;
  loading: boolean;
  onRefreshAll: () => Promise<void>;
}

type PaymentScope = 'all' | 'service' | 'room' | 'bike';

export function AdminPaymentVerificationView({
  bookings,
  payments,
  roomBookings,
  rentalBookings,
  adminEmail,
  loading,
  onRefreshAll,
}: AdminPaymentVerificationViewProps) {
  const { notify } = useToast();
  const [scope, setScope] = useState<PaymentScope>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({});
  const [showRejectFor, setShowRejectFor] = useState<string | null>(null);

  const paymentByBookingId = useMemo(() => {
    const map = new Map<string, PaymentRecord>();
    for (const p of payments) map.set(p.bookingId, p);
    return map;
  }, [payments]);

  const pendingServiceBookings = useMemo(
    () => bookings.filter((b) => b.paymentStatus === 'Payment Verification Pending'),
    [bookings]
  );
  const pendingRoomBookings = useMemo(
    () => roomBookings.filter((b) => b.paymentStatus === 'Payment Verification Pending'),
    [roomBookings]
  );
  const pendingRentalBookings = useMemo(
    () => rentalBookings.filter((b) => b.paymentStatus === 'Payment Verification Pending'),
    [rentalBookings]
  );

  const totalPending =
    pendingServiceBookings.length + pendingRoomBookings.length + pendingRentalBookings.length;

  const approveServicePayment = async (b: BookingRecord) => {
    setBusyKey(`svc_${b.bookingId}`);
    try {
      await adminUpdateBookingStatus({
        booking: b,
        payment: paymentByBookingId.get(b.bookingId) || null,
        newBookingStatus: 'Booking Confirmed',
        newPaymentStatus: 'Payment Verified',
        adminNotes: b.adminNotes || '',
        rejectionReason: '',
        actionType: 'payment_verified',
        actorEmail: adminEmail,
        logNote: 'UPI payment verified manually by admin. Booking confirmed.',
      });
      notify(`Payment verified & booking ${b.bookingId} confirmed.`, 'success');
      await onRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to approve payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const rejectServicePayment = async (b: BookingRecord) => {
    const reason = (rejectDrafts[`svc_${b.bookingId}`] || '').trim() || 'Payment not received in UPI/bank statement.';
    setBusyKey(`svc_${b.bookingId}`);
    try {
      await adminUpdateBookingStatus({
        booking: b,
        payment: paymentByBookingId.get(b.bookingId) || null,
        newBookingStatus: 'Booking Rejected',
        newPaymentStatus: 'Payment Rejected',
        adminNotes: b.adminNotes || '',
        rejectionReason: reason,
        actionType: 'payment_rejected',
        actorEmail: adminEmail,
        logNote: `Payment rejected by admin: ${reason}`,
      });
      notify(`Payment rejected for ${b.bookingId}.`, 'info');
      setShowRejectFor(null);
      await onRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reject payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const approveRoomPayment = async (b: RoomBookingRecord) => {
    setBusyKey(`room_${b.bookingId}`);
    try {
      await adminUpdateRoomBooking({
        booking: b,
        actorEmail: adminEmail,
        bookingStatus: 'Booking Confirmed',
        paymentStatus: 'Payment Verified',
        timelineNote: 'UPI payment manually verified by admin. Room confirmed.',
      });
      notify(`Room payment verified & ${b.bookingId} confirmed.`, 'success');
      await onRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to verify room payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const rejectRoomPayment = async (b: RoomBookingRecord) => {
    const reason = (rejectDrafts[`room_${b.bookingId}`] || '').trim() || 'Payment not received in UPI/bank statement.';
    setBusyKey(`room_${b.bookingId}`);
    try {
      await adminUpdateRoomBooking({
        booking: b,
        actorEmail: adminEmail,
        bookingStatus: 'Booking Rejected',
        paymentStatus: 'Payment Rejected',
        rejectionReason: reason,
        timelineNote: `Payment rejected by admin: ${reason}`,
      });
      notify(`Room payment rejected & dates released for ${b.bookingId}.`, 'info');
      setShowRejectFor(null);
      await onRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reject room payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const approveRentalPayment = async (b: RentalBookingRecord) => {
    setBusyKey(`bike_${b.bookingId}`);
    try {
      await adminUpdateRentalBooking({
        booking: b,
        bookingStatus: 'Booking Confirmed',
        paymentStatus: 'Payment Verified',
        depositStatus: b.depositStatus,
        adminEmail,
      });
      notify(`Bike rental payment verified & ${b.bookingId} confirmed.`, 'success');
      await onRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to verify bike rental payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const rejectRentalPayment = async (b: RentalBookingRecord) => {
    const reason = (rejectDrafts[`bike_${b.bookingId}`] || '').trim() || 'Payment not received in UPI/bank statement.';
    setBusyKey(`bike_${b.bookingId}`);
    try {
      await adminUpdateRentalBooking({
        booking: b,
        bookingStatus: 'Booking Rejected',
        paymentStatus: 'Payment Rejected',
        depositStatus: b.depositStatus,
        rejectionReason: reason,
        adminEmail,
      });
      notify(`Bike rental payment rejected for ${b.bookingId}.`, 'info');
      setShowRejectFor(null);
      await onRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reject bike rental payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const showServices = scope === 'all' || scope === 'service';
  const showRooms = scope === 'all' || scope === 'room';
  const showBikes = scope === 'all' || scope === 'bike';

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0B2545] via-[#134074] to-[#0B2545] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center shrink-0">
            <BellRing className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#F5B700]">
              Manual UPI Bank Verification Desk
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold mt-0.5">
              Payment Verification Queue ({totalPending} Pending)
            </h2>
            <p className="text-xs text-slate-200 mt-1">
              Customer &ldquo;I HAVE PAID&rdquo; taps never auto-approve. Verify actual credit in your UPI / bank statement before approving.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-white/10 p-1 rounded-xl shrink-0">
          {(
            [
              { id: 'all', label: `All (${totalPending})` },
              { id: 'service', label: `Services (${pendingServiceBookings.length})` },
              { id: 'room', label: `Rooms (${pendingRoomBookings.length})` },
              { id: 'bike', label: `Bikes (${pendingRentalBookings.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setScope(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                scope === t.id ? 'bg-[#F5B700] text-[#0B2545]' : 'text-slate-200 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#0B2545]" />
          Checking pending UPI payment requests...
        </div>
      ) : totalPending === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <p className="font-display text-base font-bold text-[#0B2545]">
            All payments are up to date!
          </p>
          <p className="text-xs text-slate-500">
            New customer &ldquo;I HAVE PAID&rdquo; confirmation requests across Services, Rooms, and Bike Rentals will appear here immediately.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* 1. Service & Travel Pending Payments */}
          {showServices &&
            pendingServiceBookings.map((b) => {
              const key = `svc_${b.bookingId}`;
              const isBusy = busyKey === key;
              return (
                <div
                  key={key}
                  className="bg-white border border-amber-200 rounded-2xl p-5 shadow-2xs space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#EFF6FF] text-[#0B2545] text-[11px] font-bold">
                          <Compass className="w-3 h-3 text-[#D99B16]" />
                          Service Booking
                        </span>
                        <span className="font-mono-tabular text-xs font-extrabold text-[#0B2545]">
                          {b.bookingId}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold">
                          Pending Verification
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0B2545]">
                        {b.serviceName} {b.packageName ? `— ${b.packageName}` : ''}
                      </h3>
                      <p className="text-xs text-slate-600">
                        <strong>{b.customerName}</strong> •{' '}
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Phone className="w-3 h-3" /> {b.mobile}
                        </span>{' '}
                        • Date: <strong>{b.bookingDate}</strong> • {b.adults + b.children} guest(s)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-left md:text-right">
                        <p className="text-[11px] uppercase font-bold text-slate-400">
                          UPI Payable Now
                        </p>
                        <p className="font-mono-tabular text-xl font-extrabold text-[#0B2545]">
                          {formatINR(b.payableNowAmount)}
                        </p>
                        {b.totalAmount !== b.payableNowAmount && (
                          <p className="text-[11px] text-slate-500">
                            Total: {formatINR(b.totalAmount)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void approveServicePayment(b)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          Approve Payment
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setShowRejectFor(showRejectFor === key ? null : key)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 text-xs font-bold hover:bg-rose-100 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>

                  {showRejectFor === key && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={rejectDrafts[key] || ''}
                        onChange={(e) =>
                          setRejectDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Rejection reason (e.g., Payment not credited in UPI statement)"
                        className="flex-1 min-h-[40px] px-3 py-2 text-xs border border-rose-300 rounded-xl focus:outline-none focus:border-rose-500"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void rejectServicePayment(b)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 cursor-pointer shrink-0"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

          {/* 2. Room Booking Pending Payments */}
          {showRooms &&
            pendingRoomBookings.map((b) => {
              const key = `room_${b.bookingId}`;
              const isBusy = busyKey === key;
              return (
                <div
                  key={key}
                  className="bg-white border border-amber-200 rounded-2xl p-5 shadow-2xs space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-900 text-[11px] font-bold">
                          <BedDouble className="w-3 h-3 text-indigo-600" />
                          Room Booking
                        </span>
                        <span className="font-mono-tabular text-xs font-extrabold text-[#0B2545]">
                          {b.bookingId}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold">
                          Pending Verification
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0B2545]">
                        {b.roomName} ({b.roomsBooked} room{b.roomsBooked > 1 ? 's' : ''} • {b.nights} night{b.nights > 1 ? 's' : ''})
                      </h3>
                      <p className="text-xs text-slate-600">
                        <strong>{b.customerName}</strong> •{' '}
                        <span className="font-mono-tabular">{b.mobile}</span> • {b.checkInDate} →{' '}
                        {b.checkOutDate}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-left md:text-right">
                        <p className="text-[11px] uppercase font-bold text-slate-400">
                          UPI Payable Now
                        </p>
                        <p className="font-mono-tabular text-xl font-extrabold text-[#0B2545]">
                          {formatINR(b.payableNowAmount)}
                        </p>
                        {b.totalAmount !== b.payableNowAmount && (
                          <p className="text-[11px] text-slate-500">
                            Total: {formatINR(b.totalAmount)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void approveRoomPayment(b)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          Approve Payment
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setShowRejectFor(showRejectFor === key ? null : key)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 text-xs font-bold hover:bg-rose-100 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>

                  {showRejectFor === key && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={rejectDrafts[key] || ''}
                        onChange={(e) =>
                          setRejectDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Rejection reason (e.g., UPI payment not received)"
                        className="flex-1 min-h-[40px] px-3 py-2 text-xs border border-rose-300 rounded-xl focus:outline-none focus:border-rose-500"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void rejectRoomPayment(b)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 cursor-pointer shrink-0"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

          {/* 3. Bike & Scooty Rental Pending Payments */}
          {showBikes &&
            pendingRentalBookings.map((b) => {
              const key = `bike_${b.bookingId}`;
              const isBusy = busyKey === key;
              return (
                <div
                  key={key}
                  className="bg-white border border-amber-200 rounded-2xl p-5 shadow-2xs space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-900 text-[11px] font-bold">
                          <Bike className="w-3 h-3 text-[#D99B16]" />
                          Bike &amp; Scooty Rental
                        </span>
                        <span className="font-mono-tabular text-xs font-extrabold text-[#0B2545]">
                          {b.bookingId}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold">
                          Pending Verification
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0B2545]">
                        {b.vehicleName} (
                        {b.billingMode === 'hourly'
                          ? `${b.durationHours} hr${b.durationHours > 1 ? 's' : ''}`
                          : `${b.durationDays} day${b.durationDays > 1 ? 's' : ''}`}
                        )
                      </h3>
                      <p className="text-xs text-slate-600">
                        <strong>{b.customerName}</strong> •{' '}
                        <span className="font-mono-tabular">{b.mobile}</span> • {b.startDate} →{' '}
                        {b.returnDate}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-left md:text-right">
                        <p className="text-[11px] uppercase font-bold text-slate-400">
                          Advance / Rental Payable
                        </p>
                        <p className="font-mono-tabular text-xl font-extrabold text-[#0B2545]">
                          {formatINR(b.advancePayment > 0 ? b.advancePayment : b.rentalCharges)}
                        </p>
                        {b.securityDeposit > 0 && (
                          <p className="text-[11px] text-slate-500">
                            + Deposit: {formatINR(b.securityDeposit)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void approveRentalPayment(b)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          Approve Payment
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setShowRejectFor(showRejectFor === key ? null : key)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 text-xs font-bold hover:bg-rose-100 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>

                  {showRejectFor === key && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={rejectDrafts[key] || ''}
                        onChange={(e) =>
                          setRejectDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Rejection reason (e.g., UPI payment not received)"
                        className="flex-1 min-h-[40px] px-3 py-2 text-xs border border-rose-300 rounded-xl focus:outline-none focus:border-rose-500"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void rejectRentalPayment(b)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 cursor-pointer shrink-0"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
