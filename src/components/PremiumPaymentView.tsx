import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { formatINR } from '../lib/utils';

interface PremiumPaymentViewProps {
  bookingId: string;
  customerName: string;
  serviceTitle: string;
  subTitle?: string;
  dateSummary: string;
  totalAmount: number;
  payableNowAmount: number;
  remainingAmount: number;
  securityDeposit?: number;
  upiId?: string;
  upiDisplayName?: string;
  qrDataUrl?: string;
  customQrImageUrl?: string;
  paymentInstructions?: string;
  isInquiryOnly?: boolean;
  submitting: boolean;
  submitted: boolean;
  error?: string | null;
  onBack?: () => void;
  onConfirmPaid: () => void;
  whatsappHref?: string;
  onDownloadPdf?: () => void;
  onDone?: () => void;
  doneLabel?: string;
}

export const PremiumPaymentView: React.FC<PremiumPaymentViewProps> = ({
  bookingId,
  customerName,
  serviceTitle,
  subTitle,
  dateSummary,
  totalAmount,
  payableNowAmount,
  remainingAmount,
  securityDeposit = 0,
  upiId,
  upiDisplayName = 'Riddhi Siddhi Yatra Club',
  qrDataUrl,
  customQrImageUrl,
  paymentInstructions,
  isInquiryOnly = false,
  submitting,
  submitted,
  error,
  onBack,
  onConfirmPaid,
  whatsappHref,
  onDownloadPdf,
  onDone,
  doneLabel = 'Done',
}) => {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  const handleCopy = async (text: string, which: 'id' | 'upi') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'id') {
        setCopiedId(true);
        window.setTimeout(() => setCopiedId(false), 1800);
      } else {
        setCopiedUpi(true);
        window.setTimeout(() => setCopiedUpi(false), 1800);
      }
    } catch {
      // Clipboard fallback not needed
    }
  };

  // ============================================================================
  // STATE 2: LIGHTWEIGHT SUCCESS & PENDING ADMIN VERIFICATION CONFIRMATION
  // ============================================================================
  if (submitted) {
    return (
      <div className="page-fade space-y-5">
        <div className="relative overflow-hidden rounded-3xl border border-emerald-200 bg-[#0B2545] p-6 text-center text-white shadow-md sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md">
            <CheckCircle2 className="h-9 w-9" />
          </div>

          <h3 className="mt-4 font-display text-2xl font-bold text-white sm:text-3xl">
            {isInquiryOnly
              ? 'Booking Request Submitted!'
              : 'Payment Confirmation Submitted!'}
          </h3>

          <p className="mx-auto mt-2 max-w-lg text-sm text-sky-100">
            {isInquiryOnly
              ? 'Your request is received. Our Rishikesh desk will confirm shortly.'
              : 'Your payment request is received. Admin will verify your UPI payment and confirm your booking.'}
          </p>

          <div className="mx-auto mt-5 inline-flex items-center gap-2.5 rounded-2xl border border-[#F5B700]/40 bg-white/10 px-4 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-sky-200">
              Booking ID
            </span>
            <span className="font-mono text-base font-extrabold tracking-wider text-[#F5B700]">
              {bookingId}
            </span>
            <button
              type="button"
              onClick={() => handleCopy(bookingId, 'id')}
              className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25 cursor-pointer"
              title="Copy Booking ID"
            >
              {copiedId ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="mx-auto mt-5 max-w-md rounded-2xl border border-amber-300/30 bg-amber-400/15 px-4 py-3 text-left">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#F5B700] shrink-0" />
              <p className="text-xs font-bold uppercase tracking-wider text-[#F5B700]">
                Status: Payment Verification Pending
              </p>
            </div>
            <p className="mt-1 text-xs text-sky-100/90">
              Admin verification protects every guest. Keep your Booking ID handy to track live status anytime under <strong>My Booking</strong>.
            </p>
          </div>
        </div>

        {/* Summary Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold text-slate-500">Customer Name</p>
              <p className="font-bold text-[#0B2545]">{customerName}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">Selected Service</p>
              <p className="font-bold text-[#0B2545]">{serviceTitle}</p>
              {subTitle && <p className="text-xs text-slate-500">{subTitle}</p>}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">Dates / Schedule</p>
              <p className="font-semibold text-slate-800">{dateSummary}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">
                {isInquiryOnly ? 'Estimated Amount' : 'Amount Paid / Payable Now'}
              </p>
              <p className="font-extrabold text-[#0B2545]">
                {payableNowAmount > 0 ? formatINR(payableNowAmount) : 'Quote on Confirmation'}
                {remainingAmount > 0 && (
                  <span className="ml-1.5 text-xs font-medium text-slate-500">
                    (Balance: {formatINR(remainingAmount)})
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {onDownloadPdf && (
            <button
              type="button"
              onClick={onDownloadPdf}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-[#0B2545] bg-white px-4 py-3.5 text-sm font-bold text-[#0B2545] transition hover:bg-[#EFF6FF]"
            >
              <Download className="h-4 w-4" />
              Download Receipt PDF
            </button>
          )}
          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-4 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#1ebe5d]"
            >
              <MessageCircle className="h-4 w-4" />
              Send on WhatsApp
            </a>
          )}
          {onDone && (
            <button
              type="button"
              onClick={onDone}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#0B2545] px-4 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#133868]"
            >
              {doneLabel}
            </button>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // STATE 1: UPI QR PAYMENT SCREEN + "I HAVE PAID" BUTTON
  // ============================================================================
  const qrImageToShow = qrDataUrl || customQrImageUrl || '';

  return (
    <div className="page-fade space-y-4">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-[#0B2545] p-4 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#F5B700]" />
            <span className="text-xs font-bold uppercase tracking-wider text-[#F5B700]">
              {isInquiryOnly ? 'Final Step — Confirm Request' : 'Secure UPI QR Payment'}
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1">
            <span className="text-[11px] text-sky-200">ID:</span>
            <span className="font-mono text-xs font-extrabold text-[#F5B700]">{bookingId}</span>
            <button
              type="button"
              onClick={() => handleCopy(bookingId, 'id')}
              className="text-sky-200 hover:text-white"
              title="Copy Booking ID"
            >
              {copiedId ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>
        </div>

        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-full rounded-full bg-[#F5B700]" />
        </div>

        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
          <div className="min-w-0">
            <span className="text-sky-200">Customer: </span>
            <span className="font-bold text-white">{customerName}</span>
          </div>
          <div className="min-w-0 sm:text-right">
            <span className="text-sky-200">Dates: </span>
            <span className="font-semibold text-white">{dateSummary}</span>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <span className="text-sky-200">Service: </span>
            <span className="font-bold text-white">{serviceTitle}</span>
            {subTitle && <span className="text-sky-200"> — {subTitle}</span>}
          </div>
        </div>
      </div>

      {/* Price Breakdown Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Total Amount
          </p>
          <p className="mt-1 text-lg font-extrabold text-[#0B2545]">
            {totalAmount > 0 ? formatINR(totalAmount) : 'On Quote'}
          </p>
        </div>
        <div className="rounded-2xl border-2 border-[#F5B700] bg-[#FFFBEB] p-3 text-center shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#92610A]">
            {remainingAmount > 0 ? 'Pay Advance Now' : 'Payable Now'}
          </p>
          <p className="mt-1 text-xl font-black text-[#0B2545]">
            {payableNowAmount > 0 ? formatINR(payableNowAmount) : '₹0 Now'}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-slate-200 bg-[#F4F8FC] p-3 text-center shadow-sm sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {securityDeposit > 0 ? 'Balance + Deposit' : 'Remaining Balance'}
          </p>
          <p className="mt-1 text-lg font-extrabold text-slate-800">
            {formatINR(remainingAmount)}
          </p>
          {securityDeposit > 0 && (
            <p className="text-[10px] font-medium text-slate-500">
              Incl. {formatINR(securityDeposit)} refundable deposit
            </p>
          )}
        </div>
      </div>

      {!isInquiryOnly && payableNowAmount > 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 text-center shadow-sm">
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#EFF6FF] px-3 py-1 text-xs font-bold text-[#0B2545]">
            <QrCode className="h-3.5 w-3.5 text-[#D99B16]" />
            Scan &amp; Pay {formatINR(payableNowAmount)} via Any UPI App
          </div>

          <div className="mt-4 flex justify-center">
            {qrImageToShow ? (
              <div className="relative rounded-3xl border-2 border-[#F5B700] bg-white p-3 shadow-md">
                <img
                  src={qrImageToShow}
                  alt="Official UPI Payment QR Code"
                  width={224}
                  height={224}
                  className="h-52 w-52 rounded-xl object-contain sm:h-56 sm:w-56"
                />
              </div>
            ) : (
              <div className="w-full max-w-sm rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left text-xs text-amber-900">
                <p className="font-bold">Direct UPI / Desk Payment</p>
                <p className="mt-1">
                  Pay <strong>{formatINR(payableNowAmount)}</strong> to{' '}
                  <strong>{upiDisplayName}</strong> and click <strong>I HAVE PAID</strong> below, or confirm directly on WhatsApp.
                </p>
              </div>
            )}
          </div>

          {upiId && (
            <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-500">UPI ID:</span>
              <span className="truncate font-mono font-bold text-[#0B2545]">{upiId}</span>
              <button
                type="button"
                onClick={() => handleCopy(upiId, 'upi')}
                className="shrink-0 rounded-lg bg-[#0B2545] px-2 py-1 text-[11px] font-bold text-white hover:bg-[#163d6e]"
              >
                {copiedUpi ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          {/* Scanning Steps */}
          <div className="mt-4 grid gap-2 text-left text-xs text-slate-600 sm:grid-cols-3">
            <div className="flex items-start gap-2 rounded-xl bg-[#F8FBFF] p-2.5">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#0B2545]" />
              <span>
                <strong className="text-[#0B2545]">1. Scan QR</strong> in Google Pay, PhonePe, Paytm or BHIM
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-xl bg-[#F8FBFF] p-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0B2545]" />
              <span>
                <strong className="text-[#0B2545]">2. Pay {formatINR(payableNowAmount)}</strong> to {upiDisplayName}
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-xl bg-[#F8FBFF] p-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#0B2545]" />
              <span>
                <strong className="text-[#0B2545]">3. Tap I HAVE PAID</strong> for fast admin verification
              </span>
            </div>
          </div>

          {paymentInstructions && (
            <p className="mt-3 text-xs text-slate-500">{paymentInstructions}</p>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary Action Footer */}
      <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-bold text-[#0B2545] transition-colors hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
        )}

        <button
          type="button"
          onClick={onConfirmPaid}
          disabled={submitting}
          className="flex flex-1 items-center justify-center gap-2.5 rounded-2xl bg-[#F5B700] hover:bg-[#e5aa00] active:scale-[0.98] px-6 py-4 text-base font-black tracking-wide text-[#0B2545] shadow-md transition-transform duration-150 disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Submitting Confirmation...
            </>
          ) : isInquiryOnly || payableNowAmount <= 0 ? (
            <>
              <CheckCircle2 className="h-5 w-5" />
              CONFIRM BOOKING REQUEST
            </>
          ) : (
            <>
              <CheckCircle2 className="h-5 w-5" />
              I HAVE PAID {formatINR(payableNowAmount)}
            </>
          )}
        </button>
      </div>

      <p className="text-center text-[11px] text-slate-500">
        No UTR needed. Admin verifies UPI payment and confirms your booking.
      </p>
    </div>
  );
};
