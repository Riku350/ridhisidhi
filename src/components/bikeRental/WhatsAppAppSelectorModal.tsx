import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Info, ShieldCheck, X } from 'lucide-react';
import { normalizeDigits } from '../../lib/utils';

interface WhatsAppAppSelectorModalProps {
  phoneNumber: string;
  message: string;
  onClose: () => void;
}

function WhatsAppStandardIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-11 h-11 shrink-0" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#25D366" />
      <path
        fill="#FFFFFF"
        d="M24 11.5c-6.85 0-12.4 5.55-12.4 12.4 0 2.38.67 4.7 1.94 6.7L11.8 36.5l6.1-1.6a12.35 12.35 0 0 0 6.1 1.6c6.85 0 12.4-5.55 12.4-12.4S30.85 11.5 24 11.5zm7.18 17.4c-.3.84-1.74 1.62-2.42 1.72-.63.1-1.43.14-2.3-.14-.53-.17-1.2-.4-2.08-.78-3.66-1.58-6.05-5.27-6.24-5.52-.18-.24-1.5-1.99-1.5-3.8 0-1.8.95-2.69 1.29-3.06.34-.37.74-.46.99-.46.25 0 .49.01.7.02.23.01.53-.09.83.63.3.73 1.03 2.52 1.12 2.7.09.18.15.4.03.64-.12.25-.18.4-.37.62-.18.21-.39.48-.55.64-.18.18-.37.38-.16.74.21.37.95 1.57 2.04 2.54 1.4 1.25 2.58 1.64 2.95 1.82.37.18.58.15.8-.09.21-.25.92-1.08 1.17-1.45.24-.37.49-.31.83-.18.34.12 2.15 1.02 2.52 1.2.37.19.61.28.7.43.09.16.09.9-.21 1.74z"
      />
    </svg>
  );
}

function WhatsAppBusinessIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-11 h-11 shrink-0" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#075E54" />
      <path
        fill="#FFFFFF"
        d="M24 11.5c-6.85 0-12.4 5.55-12.4 12.4 0 2.38.67 4.7 1.94 6.7L11.8 36.5l6.1-1.6a12.35 12.35 0 0 0 6.1 1.6c6.85 0 12.4-5.55 12.4-12.4S30.85 11.5 24 11.5z"
        opacity="0.22"
      />
      <text
        x="24"
        y="31"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="21"
        fontWeight="800"
        fontFamily="system-ui, sans-serif"
      >
        B
      </text>
      <circle cx="34" cy="14" r="4" fill="#F5B700" />
    </svg>
  );
}

export function WhatsAppAppSelectorModal({
  phoneNumber,
  message,
  onClose,
}: WhatsAppAppSelectorModalProps) {
  const [copied, setCopied] = useState(false);

  const digits = normalizeDigits(phoneNumber);
  const internationalPhone = digits.length === 10 ? `91${digits}` : digits || '919997393864';
  const encodedText = encodeURIComponent(message);

  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');

  // Standard click-to-chat URLs (OS app chooser + browser fallback)
  const standardWaUrl = `https://wa.me/${internationalPhone}?text=${encodedText}`;
  const webFallbackUrl = `https://web.whatsapp.com/send?phone=${internationalPhone}&text=${encodedText}`;
  const businessWaUrl = isAndroid
    ? `intent://send/?phone=${internationalPhone}&text=${encodedText}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(standardWaUrl)};end`
    : `https://api.whatsapp.com/send?phone=${internationalPhone}&text=${encodedText}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-selector-heading"
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B2545] text-white px-6 py-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              Riddhi Siddhi Yatra Club • +91 {digits.slice(-10) || '9997393864'}
            </p>
            <h2
              id="wa-selector-heading"
              className="font-display text-lg sm:text-xl font-bold mt-1"
            >
              WhatsApp se booking details bhejein
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp chooser"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Apni pasand ka WhatsApp app chunein. Aapki poori Hindi booking details pehle se tayar hain — app khulne par details check karein aur <strong>Send</strong> par tap karein.
          </p>

          {/* Two App Option Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <a
              href={standardWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-3.5 p-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 hover:border-[#25D366] transition-all shadow-2xs"
            >
              <WhatsAppStandardIcon />
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold text-base text-[#0B2545] group-hover:text-emerald-800">
                  WhatsApp
                </p>
                <p className="text-[11px] text-slate-600">Standard WhatsApp App</p>
              </div>
              <ExternalLink className="w-4 h-4 text-emerald-700 shrink-0" />
            </a>

            <a
              href={businessWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-3.5 p-4 rounded-2xl border-2 border-teal-200 bg-teal-50/60 hover:bg-teal-50 hover:border-[#075E54] transition-all shadow-2xs"
            >
              <WhatsAppBusinessIcon />
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold text-base text-[#0B2545] group-hover:text-teal-900">
                  WhatsApp Business
                </p>
                <p className="text-[11px] text-slate-600">Business / Dual Account</p>
              </div>
              <ExternalLink className="w-4 h-4 text-teal-800 shrink-0" />
            </a>
          </div>

          {/* Browser Fallback & Copy Message */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <a
              href={webFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B2545] hover:text-[#D99B16] underline underline-offset-2"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              App available nahi hai? Browser WhatsApp Web kholein
            </a>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B2545] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Message Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Hindi Message
                </>
              )}
            </button>
          </div>

          {/* Message Preview */}
          <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Prepared Hindi Booking Message Preview
            </p>
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 leading-relaxed max-h-44 overflow-y-auto">
              {message}
            </pre>
          </div>

          {/* Transparent Multi-Account & Manual Confirmation Notice */}
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 space-y-1.5 text-[11px] text-amber-950 leading-relaxed">
            <p className="flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Agar aapke phone mein multiple WhatsApp accounts hain, toh phone ka app chooser ya WhatsApp interface aapko account select karne dega. Message automatic send nahi hota — kripya review karke khud <strong>Send</strong> dabayein.
              </span>
            </p>
            <p className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0B2545] shrink-0 mt-0.5" />
              <span>
                <strong>Note:</strong> WhatsApp message bhejne ke baad booking automatic confirm nahi hoti. Admin documents aur payment verify karne ke baad confirmation denge.
              </span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
