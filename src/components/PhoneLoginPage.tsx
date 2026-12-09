import React, { useEffect, useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Loader2,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  TicketCheck,
  User as UserIcon,
} from 'lucide-react';
import type { WebsiteSettings } from '../types/models';
import {
  clearPhoneRecaptchaVerifier,
  fetchPhoneProviderStatus,
  formatIndianPhoneE164,
  mapPhoneAuthError,
  PHONE_OTP_RESEND_SECONDS,
  sendRealFirebasePhoneOtp,
  upsertCustomerProfileRecord,
  useCustomerAuth,
  verifyRealFirebasePhoneOtp,
  type PhoneAuthErrorDetails,
  type PhoneProviderStatus,
} from '../lib/customerAuth';
import { buildWhatsAppLink, isValidImageSrc } from '../lib/utils';
import { useToast } from './Toast';

interface PhoneLoginPageProps {
  settings: WebsiteSettings;
  onSuccessGoToMyBookings: () => void;
  onGoHome: () => void;
}

const RECAPTCHA_CONTAINER_ID = 'rsyc-phone-recaptcha-container';
const OTP_LENGTH = 6;

export function PhoneLoginPage({
  settings,
  onSuccessGoToMyBookings,
  onGoHome,
}: PhoneLoginPageProps) {
  const { notify } = useToast();
  const {
    authReady,
    isCustomerSignedIn,
    isAdminSignedIn,
    customerProfile,
    verifiedMobile10,
    refreshProfile,
    saveCustomerName,
    signOutCustomer,
  } = useCustomerAuth();

  const [step, setStep] = useState<'phone' | 'otp' | 'name'>('phone');
  const [mobileInput, setMobileInput] = useState('');
  const [sentPhoneE164, setSentPhoneE164] = useState('');
  const [sentMobile10, setSentMobile10] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [recaptchaMode, setRecaptchaMode] = useState<'invisible' | 'normal'>('invisible');

  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [sendAttemptCount, setSendAttemptCount] = useState(0);

  const [errorDetails, setErrorDetails] = useState<PhoneAuthErrorDetails | null>(null);
  const [otpSentNotice, setOtpSentNotice] = useState('');
  const [providerStatus, setProviderStatus] = useState<PhoneProviderStatus | null>(null);

  const [customerNameInput, setCustomerNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);

  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Check real Firebase Phone Auth provider status (non-secret diagnostic)
  useEffect(() => {
    let mounted = true;
    void fetchPhoneProviderStatus().then((status) => {
      if (mounted && status) {
        setProviderStatus(status);
      }
    });
    return () => {
      mounted = false;
      clearPhoneRecaptchaVerifier(RECAPTCHA_CONTAINER_ID);
    };
  }, []);

  // Live resend countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleMobileChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 10);
    setMobileInput(digitsOnly);
    if (errorDetails) setErrorDetails(null);
  };

  const handleSendOtp = async (e?: React.FormEvent, isResend = false) => {
    e?.preventDefault();
    setErrorDetails(null);
    setOtpSentNotice('');

    if (isResend && resendCooldown > 0) return;
    if (sendAttemptCount >= 5) {
      setErrorDetails({
        code: 'auth/too-many-requests',
        message: 'Too many OTP requests in this session. Please wait a few minutes before retrying.',
        canRetry: false,
      });
      return;
    }

    const formatted = formatIndianPhoneE164(isResend ? sentMobile10 || mobileInput : mobileInput);
    if (!formatted.valid) {
      setErrorDetails({
        code: 'auth/invalid-phone-number',
        message: formatted.error || 'Please enter a valid 10-digit Indian mobile number.',
        canRetry: true,
      });
      return;
    }

    setSendingOtp(true);
    try {
      const result = await sendRealFirebasePhoneOtp(
        formatted.mobile10,
        RECAPTCHA_CONTAINER_ID,
        recaptchaMode,
        undefined,
        () => {
          setErrorDetails({
            code: 'auth/captcha-check-failed',
            message: 'reCAPTCHA expired. Please complete verification and try again.',
            requiresVisibleCaptcha: true,
            canRetry: true,
          });
        }
      );

      setConfirmationResult(result.confirmationResult);
      setSentMobile10(result.mobile10);
      setSentPhoneE164(result.phoneE164);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setStep('otp');
      setResendCooldown(PHONE_OTP_RESEND_SECONDS);
      setSendAttemptCount((c) => c + 1);
      setOtpSentNotice(
        isResend
          ? `New 6-digit SMS OTP sent to +91 ${result.mobile10.slice(0, 5)} ${result.mobile10.slice(5)}.`
          : `6-digit SMS OTP sent to +91 ${result.mobile10.slice(0, 5)} ${result.mobile10.slice(5)}.`
      );
      notify('OTP sent to your mobile number via SMS.', 'success');

      window.setTimeout(() => {
        otpInputRefs.current[0]?.focus();
      }, 120);
    } catch (err) {
      const mapped = mapPhoneAuthError(err);
      setErrorDetails(mapped);
      if (mapped.requiresVisibleCaptcha && recaptchaMode !== 'normal') {
        setRecaptchaMode('normal');
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleOtpDigitChange = (index: number, raw: string) => {
    if (errorDetails) setErrorDetails(null);
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle full 6-digit SMS auto-fill or paste
    if (digits.length > 1) {
      const next = [...otpDigits];
      for (let i = 0; i < digits.length && index + i < OTP_LENGTH; i += 1) {
        next[index + i] = digits[i];
      }
      setOtpDigits(next);
      const nextFocusIdx = Math.min(OTP_LENGTH - 1, index + digits.length);
      otpInputRefs.current[nextFocusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digits;
      return next;
    });
    if (index < OTP_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setOtpDigits(next);
    const focusIdx = Math.min(OTP_LENGTH - 1, pasted.length);
    otpInputRefs.current[focusIdx]?.focus();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorDetails(null);

    if (!confirmationResult) {
      setErrorDetails({
        code: 'auth/session-expired',
        message: 'OTP session expired. Please enter your mobile number and request a new OTP.',
        canRetry: true,
      });
      setStep('phone');
      return;
    }

    const code = otpDigits.join('');
    if (!/^[0-9]{6}$/.test(code)) {
      setErrorDetails({
        code: 'auth/invalid-verification-code',
        message: 'Please enter all 6 digits of the OTP sent to your mobile number.',
        canRetry: true,
      });
      return;
    }

    setVerifyingOtp(true);
    try {
      const verifiedUser = await verifyRealFirebasePhoneOtp(confirmationResult, code);
      const profile = await upsertCustomerProfileRecord(verifiedUser).catch(() => null);
      await refreshProfile();
      notify('Mobile number verified! Welcome to Riddhi Siddhi Yatra Club.', 'success');

      if (!profile?.name || profile.name.trim().length < 2) {
        setStep('name');
      } else {
        onSuccessGoToMyBookings();
      }
    } catch (err) {
      const mapped = mapPhoneAuthError(err);
      setErrorDetails(mapped);
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleChangeMobileNumber = () => {
    clearPhoneRecaptchaVerifier(RECAPTCHA_CONTAINER_ID);
    setConfirmationResult(null);
    setOtpDigits(Array(OTP_LENGTH).fill(''));
    setOtpSentNotice('');
    setErrorDetails(null);
    setStep('phone');
  };

  const handleSaveOptionalName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customerNameInput.trim();
    if (!trimmed) {
      onSuccessGoToMyBookings();
      return;
    }
    setSavingName(true);
    try {
      await saveCustomerName(trimmed);
      notify('Profile saved! Your bookings will now auto-fill your name & mobile.', 'success');
      onSuccessGoToMyBookings();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save name right now.', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handleLogout = async () => {
    await signOutCustomer();
    setStep('phone');
    setMobileInput('');
    setOtpDigits(Array(OTP_LENGTH).fill(''));
    setConfirmationResult(null);
    setOtpSentNotice('');
    setErrorDetails(null);
    notify('Logged out successfully.', 'info');
  };

  const maskedFormattedMobile = sentMobile10
    ? `+91 ${sentMobile10.slice(0, 5)} ${sentMobile10.slice(5)}`
    : sentPhoneE164;

  return (
    <section className="min-h-[82vh] bg-[#0B2545] py-8 sm:py-12 px-4 flex items-center justify-center">
      <div className="w-full max-w-md space-y-5">
        {/* Back button */}
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-300 hover:text-[#F5B700] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>

        {/* Main Navy / Gold Auth Card */}
        <div className="rounded-3xl bg-[#0F2F57] border border-[#F5B700]/30 shadow-2xl p-6 sm:p-8 text-white space-y-6">
          {/* Brand Header */}
          <div className="text-center space-y-3">
            <div className="flex justify-center">
              {settings.logoUrl && isValidImageSrc(settings.logoUrl) ? (
                <img
                  src={settings.logoUrl}
                  alt={settings.businessName}
                  width={56}
                  height={56}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-2xl object-cover bg-white p-1 shadow-md"
                />
              ) : (
                <span className="h-14 w-14 rounded-2xl bg-[#F5B700] text-[#0B2545] font-display font-extrabold text-xl flex items-center justify-center shadow-md">
                  RS
                </span>
              )}
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                WELCOME TO RIDDHI SIDDHI YATRA CLUB
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 mt-1.5">
                Login with your mobile number to manage your bookings.
              </p>
            </div>
          </div>

          {!authReady ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-sm text-slate-200">
              <Loader2 className="w-6 h-6 animate-spin text-[#F5B700]" />
              <span>Checking login session...</span>
            </div>
          ) : isCustomerSignedIn && step !== 'name' ? (
            /* Already logged in customer view */
            <div className="space-y-4">
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-4 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-200">
                    Verified Mobile Account
                  </p>
                  <p className="font-mono-tabular text-base font-extrabold text-white mt-0.5">
                    +91 {verifiedMobile10.slice(0, 5)} {verifiedMobile10.slice(5)}
                  </p>
                  {customerProfile?.name && (
                    <p className="text-xs text-slate-200 truncate">{customerProfile.name}</p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onSuccessGoToMyBookings}
                className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] active:scale-[0.98] text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-transform cursor-pointer"
              >
                <TicketCheck className="w-4 h-4" />
                Open My Bookings
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-[#F5B700]" />
                Logout
              </button>
            </div>
          ) : step === 'name' && isCustomerSignedIn ? (
            /* First-login quick optional name step */
            <form onSubmit={handleSaveOptionalName} className="space-y-4">
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3.5 flex items-center gap-2.5 text-xs text-emerald-100">
                <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
                <span>
                  Mobile <strong>+91 {verifiedMobile10}</strong> verified successfully!
                </span>
              </div>

              <div>
                <label
                  htmlFor="customer-profile-name"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-1.5"
                >
                  Your Full Name (Optional)
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="customer-profile-name"
                    type="text"
                    value={customerNameInput}
                    onChange={(e) => setCustomerNameInput(e.target.value)}
                    placeholder="Enter your name for faster bookings"
                    maxLength={120}
                    className="w-full min-h-[50px] pl-10 pr-4 py-3 rounded-xl bg-white text-[#0B2545] font-semibold text-sm placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-[#F5B700]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingName}
                className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] active:scale-[0.98] disabled:opacity-60 text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-transform cursor-pointer"
              >
                {savingName ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                CONTINUE TO MY BOOKINGS
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onSuccessGoToMyBookings}
                className="w-full text-center text-xs font-semibold text-slate-300 hover:text-white cursor-pointer py-1"
              >
                Skip for now
              </button>
            </form>
          ) : step === 'phone' ? (
            /* STEP 1: MOBILE NUMBER INPUT (+91 India Auto-Selected) */
            <form onSubmit={(e) => void handleSendOtp(e, false)} className="space-y-4">
              {isAdminSignedIn && (
                <div className="rounded-xl bg-amber-400/15 border border-amber-300/40 p-3 text-xs text-amber-100">
                  You are currently signed in as an Admin via Google. Continuing with Mobile OTP
                  will switch this session to a Customer login.
                </div>
              )}

              {providerStatus?.phoneProviderEnabled === false && !errorDetails && (
                <div className="rounded-xl bg-amber-400/15 border border-amber-300/45 p-3.5 text-xs text-amber-100 space-y-1">
                  <p className="font-bold text-[#F5B700] flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    Firebase Phone Auth Setup Required
                  </p>
                  <p className="leading-relaxed">
                    Phone OTP sign-in is currently turned off in Firebase Console for project{' '}
                    <span className="font-mono-tabular">{providerStatus.projectId}</span>. Once
                    enabled in Firebase Console → Authentication → Phone, real SMS OTPs will deliver
                    automatically.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="login-mobile-input"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-1.5"
                >
                  Mobile Number / मोबाइल नंबर
                </label>
                <div className="flex items-stretch rounded-xl overflow-hidden bg-white focus-within:ring-2 focus-within:ring-[#F5B700] shadow-sm">
                  <div
                    aria-label="India country code +91"
                    className="px-3.5 flex items-center gap-1.5 bg-slate-100 border-r border-slate-200 text-[#0B2545] font-bold text-sm shrink-0 select-none"
                  >
                    <span role="img" aria-label="India">
                      🇮🇳
                    </span>
                    <span className="font-mono-tabular">+91</span>
                  </div>
                  <input
                    id="login-mobile-input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    value={mobileInput}
                    onChange={(e) => handleMobileChange(e.target.value)}
                    placeholder="Enter 10-digit mobile number"
                    className="flex-1 min-h-[52px] px-3.5 py-3 bg-white text-[#0B2545] font-mono-tabular font-bold text-base tracking-wider placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 outline-none"
                    required
                  />
                </div>
              </div>

              {/* Real Firebase reCAPTCHA host (invisible by default; visible widget if fallback triggered) */}
              <div
                className={
                  recaptchaMode === 'normal'
                    ? 'flex justify-center py-1 rounded-xl bg-white/5 border border-white/10'
                    : 'sr-only'
                }
              >
                <div id={RECAPTCHA_CONTAINER_ID} />
              </div>

              {errorDetails && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-500/20 border border-rose-300/40 p-3.5 text-xs text-rose-100 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold leading-relaxed">{errorDetails.message}</p>
                    {errorDetails.providerDisabled && (
                      <p className="text-[11px] text-rose-200/90">
                        Admin action: Open Firebase Console → Authentication → Sign-in method →
                        Enable Phone Provider.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={sendingOtp || mobileInput.length < 10}
                className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] active:scale-[0.98] disabled:opacity-50 text-[#0B2545] font-display font-extrabold text-sm tracking-wide inline-flex items-center justify-center gap-2 transition-transform cursor-pointer shadow-md"
              >
                {sendingOtp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    SENDING SMS OTP...
                  </>
                ) : (
                  <>
                    CONTINUE
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <p className="text-[11px] text-slate-300 text-center flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#F5B700] shrink-0" />
                Protected by Firebase SMS Verification &amp; reCAPTCHA
              </p>
            </form>
          ) : (
            /* STEP 2: 6-DIGIT SMS OTP VERIFICATION */
            <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
              {/* OTP Sent Confirmation + Change Mobile Number */}
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-emerald-100">
                  <Smartphone className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <p className="leading-snug">
                    {otpSentNotice || `6-digit SMS OTP sent to ${maskedFormattedMobile}.`}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-white/10">
                  <span className="font-mono-tabular text-xs font-bold text-white">
                    {maskedFormattedMobile}
                  </span>
                  <button
                    type="button"
                    onClick={handleChangeMobileNumber}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#F5B700] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Change mobile number
                  </button>
                </div>
              </div>

              {/* 6-Digit OTP Input Boxes */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-2 text-center">
                  Enter 6-Digit OTP / 6 अंकों का OTP दर्ज करें
                </label>
                <div className="grid grid-cols-6 gap-2 sm:gap-2.5" onPaste={handleOtpPaste}>
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        otpInputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      maxLength={idx === 0 ? 6 : 1}
                      aria-label={`OTP digit ${idx + 1}`}
                      value={digit}
                      onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      className="w-full h-12 sm:h-14 rounded-xl bg-white text-[#0B2545] text-center font-mono-tabular text-lg sm:text-xl font-extrabold outline-none focus:ring-2 focus:ring-[#F5B700] shadow-sm"
                    />
                  ))}
                </div>
              </div>

              {/* Keep reCAPTCHA container mounted for Resend OTP */}
              <div
                className={
                  recaptchaMode === 'normal'
                    ? 'flex justify-center py-1 rounded-xl bg-white/5 border border-white/10'
                    : 'sr-only'
                }
              >
                <div id={RECAPTCHA_CONTAINER_ID} />
              </div>

              {errorDetails && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-500/20 border border-rose-300/40 p-3.5 text-xs text-rose-100 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <p className="font-semibold leading-relaxed">{errorDetails.message}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={verifyingOtp || otpDigits.join('').length < OTP_LENGTH}
                className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#F5B700] hover:bg-[#ffca2c] active:scale-[0.98] disabled:opacity-50 text-[#0B2545] font-display font-extrabold text-sm tracking-wide inline-flex items-center justify-center gap-2 transition-transform cursor-pointer shadow-md"
              >
                {verifyingOtp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    VERIFYING OTP...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    VERIFY OTP
                  </>
                )}
              </button>

              {/* Resend OTP with 45s countdown */}
              <div className="pt-1 flex items-center justify-between text-xs">
                <span className="text-slate-300">Didn&apos;t receive SMS?</span>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || sendingOtp}
                  onClick={() => void handleSendOtp(undefined, true)}
                  className={`inline-flex items-center gap-1.5 font-bold cursor-pointer ${
                    resendCooldown > 0 || sendingOtp
                      ? 'text-slate-400 cursor-not-allowed'
                      : 'text-[#F5B700] hover:underline'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sendingOtp ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0 ? `RESEND OTP (${resendCooldown}s)` : 'RESEND OTP'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Support Footer */}
        <div className="text-center text-xs text-slate-300 space-y-2">
          <p>Need help with login or bookings?</p>
          <a
            href={buildWhatsAppLink(
              settings.whatsappNumber,
              'Namaste Riddhi Siddhi Yatra Club, I need help with mobile OTP login / my booking.'
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold"
          >
            <MessageCircle className="w-4 h-4 text-[#25D366]" />
            WhatsApp Support (+91 {settings.whatsappNumber})
          </a>
        </div>
      </div>
    </section>
  );
}
