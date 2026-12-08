import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MessageCircle,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { BookingLookupRecord, BookingStatus, WebsiteSettings } from '../types/models';
import { lookupCustomerBooking } from '../lib/firestoreService';
import { buildWhatsAppLink, downloadBookingReceiptPdf, formatINR } from '../lib/utils';

interface TrackBookingPageProps {
  settings: WebsiteSettings;
  prefillBookingId?: string;
  prefillMobile?: string;
}

const STANDARD_STEPS: BookingStatus[] = [
  'Booking Submitted',
  'Payment Verification Pending',
  'Payment Verified',
  'Booking Confirmed',
  'Service Scheduled',
  'Service Completed',
];

function getStepIndex(status: BookingStatus): number {
  const idx = STANDARD_STEPS.indexOf(status);
  return idx >= 0 ? idx : 1;
}

export function TrackBookingPage({
  settings,
  prefillBookingId = '',
  prefillMobile = '',
}: TrackBookingPageProps) {
  const [bookingId, setBookingId] = useState(prefillBookingId);
  const [mobile, setMobile] = useState(prefillMobile);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BookingLookupRecord | null>(null);
  const [searched, setSearched] = useState(false);

  const runLookup = async (idValue: string, mobileValue: string) => {
    setError('');
    setSearched(false);
    setResult(null);

    const cleanId = idValue.trim().toUpperCase();
    const cleanMob = mobileValue.replace(/\D/g, '');
    if (!cleanId || !cleanMob) {
      setError('Please enter both your Booking ID and registered mobile number.');
      return;
    }

    setLoading(true);
    try {
      const record = await lookupCustomerBooking(cleanId, cleanMob);
      setResult(record);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to look up booking.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (prefillBookingId && prefillMobile) {
      setBookingId(prefillBookingId);
      setMobile(prefillMobile);
      void runLookup(prefillBookingId, prefillMobile);
    }
  }, [prefillBookingId, prefillMobile]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(bookingId, mobile);
  };

  const isNegativeTerminal =
    result &&
    (result.bookingStatus === 'Booking Rejected' ||
      result.bookingStatus === 'Booking Cancelled' ||
      result.paymentStatus === 'Payment Rejected');

  const currentIdx = result ? getStepIndex(result.bookingStatus) : 0;

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-10">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900 tracking-tight">
          Track My Booking
        </h1>
        <p className="mt-3 text-base text-slate-600 leading-relaxed">
          Enter your unique Booking ID and registered mobile number to view real-time verification and confirmation updates. Your booking is private and never exposed to other visitors.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
      >
        <div className="md:col-span-5">
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Booking ID *</label>
          <input
            type="text"
            value={bookingId}
            onChange={(e) => setBookingId(e.target.value.toUpperCase())}
            placeholder="e.g. RSSC-2026-AB12CD"
            maxLength={32}
            className="w-full px-3.5 py-2.5 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
          />
        </div>
        <div className="md:col-span-4">
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Registered Mobile *</label>
          <input
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="10-digit mobile number"
            maxLength={15}
            className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
          />
        </div>
        <div className="md:col-span-3">
          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Check Status
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-3 text-sm text-red-800">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {searched && !result && !error && (
        <div className="p-8 rounded-xl bg-white border border-slate-200 text-center space-y-2">
          <p className="font-medium text-slate-900">No matching booking found</p>
          <p className="text-sm text-slate-600">
            Double-check both your Booking ID and the exact mobile number used during booking. Need help? Message us on WhatsApp at{' '}
            <span className="font-mono-tabular font-medium">{settings.whatsappNumber}</span>.
          </p>
        </div>
      )}

      {result && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Header summary */}
          <div className="p-6 sm:p-8 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="font-mono-tabular text-sm font-semibold text-[#0B4F6C]">{result.bookingId}</p>
              <h2 className="font-display text-2xl font-semibold text-slate-900 mt-1">
                {result.serviceName}
                {result.packageName ? ` — ${result.packageName}` : ''}
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {result.customerDisplayName} · {result.bookingDate}
                {result.endDate ? ` to ${result.endDate}` : ''} · {result.guestCount}{' '}
                {result.guestCount === 1 ? 'traveller' : 'travellers'}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <span className="block text-xs text-slate-500">Booking Status</span>
              <span
                className={`inline-flex items-center gap-1.5 text-sm font-semibold mt-0.5 ${
                  isNegativeTerminal
                    ? 'text-red-700'
                    : result.bookingStatus === 'Booking Confirmed' ||
                        result.bookingStatus === 'Service Scheduled' ||
                        result.bookingStatus === 'Service Completed'
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                {isNegativeTerminal ? (
                  <XCircle className="w-4 h-4" />
                ) : result.paymentStatus === 'Payment Verified' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Clock className="w-4 h-4" />
                )}
                {result.bookingStatus}
              </span>
              <span className="block text-xs text-slate-500 mt-1">
                Payment: <strong className="text-slate-700">{result.paymentStatus}</strong>
              </span>
            </div>
          </div>

          {result.isTicketRequest && (
            <div className="px-6 sm:px-8 py-3 bg-amber-50/70 border-b border-amber-200/70 text-xs text-amber-950">
              Ticket Request Notice: Ticket confirmation is subject to live carrier availability and official ticket issuance by our desk.
            </div>
          )}

          {isNegativeTerminal && result.rejectionReason && (
            <div className="mx-6 sm:mx-8 mt-6 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
              <p className="font-semibold">Desk Explanation:</p>
              <p className="mt-1">{result.rejectionReason}</p>
            </div>
          )}

          {/* Status Stepper */}
          <div className="p-6 sm:p-8 space-y-6">
            <h3 className="text-sm font-semibold text-slate-900">Status Progress Timeline</h3>

            <ol className="space-y-4">
              {STANDARD_STEPS.map((stepLabel, idx) => {
                const completed = !isNegativeTerminal && idx <= currentIdx;
                const isCurrent = !isNegativeTerminal && idx === currentIdx;
                return (
                  <li key={stepLabel} className="flex items-start gap-4">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border text-xs font-mono-tabular font-semibold ${
                        completed
                          ? 'bg-[#0B4F6C] border-[#0B4F6C] text-white'
                          : 'bg-white border-slate-300 text-slate-400'
                      }`}
                    >
                      {completed ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                    </div>
                    <div className="pt-0.5">
                      <p
                        className={`text-sm font-medium ${
                          isCurrent
                            ? 'text-[#0B4F6C] font-semibold'
                            : completed
                              ? 'text-slate-900'
                              : 'text-slate-400'
                        }`}
                      >
                        {stepLabel}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Activity History Log */}
            {result.timeline && result.timeline.length > 0 && (
              <div className="pt-6 border-t border-slate-100 space-y-3">
                <h4 className="text-xs font-semibold text-slate-500">Verification Updates</h4>
                <div className="space-y-2.5">
                  {result.timeline.map((entry, idx) => (
                    <div
                      key={`${entry.step}-${idx}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs p-3 rounded-lg bg-slate-50 border border-slate-200/60"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{entry.step}</span>
                        {entry.note && <span className="text-slate-600"> — {entry.note}</span>}
                      </div>
                      <span className="font-mono-tabular text-slate-500 shrink-0">
                        {new Date(entry.timestamp).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Financial summary & Actions */}
            <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <div className="text-sm text-slate-600">
                Total:{' '}
                <strong className="font-mono-tabular text-slate-950">
                  {result.totalAmount > 0 ? formatINR(result.totalAmount) : 'Pending Desk Quote'}
                </strong>
                {result.payableNowAmount > 0 && (
                  <span className="ml-3">
                    Payable/Submitted:{' '}
                    <strong className="font-mono-tabular text-[#0B4F6C]">
                      {formatINR(result.payableNowAmount)}
                    </strong>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => downloadBookingReceiptPdf(result, settings)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {result.paymentStatus === 'Payment Verified' ? 'Download Receipt PDF' : 'Download Summary PDF'}
                </button>
                <a
                  href={buildWhatsAppLink(
                    settings.whatsappNumber,
                    `Hello Riddhi Siddhi Yatra Club, I am checking on Booking ID ${result.bookingId} (${result.serviceName}).`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937]"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp Support
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 text-[#146C43] shrink-0" />
        <span>Protected by rate-limited cryptographic lookup; identity documents are never exposed publicly.</span>
      </div>
    </section>
  );
}
