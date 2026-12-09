import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Fuel,
  HardHat,
  IndianRupee,
  Loader2,
  MapPin,
  MessageCircle,
  Printer,
  ShieldCheck,
  Tag,
  Upload,
} from 'lucide-react';
import type {
  Offer,
  RentalBookingRecord,
  RentalDateLock,
  RentalDocumentCategory,
  RentalUploadedDocDraft,
  RentalVehicle,
  WebsiteSettings,
} from '../../types/models';
import {
  buildHindiRentalWhatsAppMessage,
  enumerateRentalDateRange,
  formatDateReadable,
  formatTime12Hour,
  prepareBikeRentalBooking,
  submitBikeRentalBooking,
  VEHICLE_CATEGORY_LABELS,
  type PrepareRentalResponse,
} from '../../lib/bikeRentalService';
import { generateBikeRentalPdf } from '../../lib/bikeRentalPdf';
import { DEFAULT_DEPOSIT_REFUND_POLICY, DEFAULT_RENTAL_TERMS } from '../../lib/defaults';
import { formatUserFriendlyError } from '../../lib/firebase';
import {
  compressPrivateDocument,
  formatINR,
  normalizeDigits,
  todayIsoDate,
} from '../../lib/utils';
import { FileUploadField } from '../FileUploadField';
import { PremiumPaymentView } from '../PremiumPaymentView';
import { SafeImage } from '../SafeImage';
import { WhatsAppAppSelectorModal } from './WhatsAppAppSelectorModal';
import { useToast } from '../Toast';
import { useCustomerAuth } from '../../lib/customerAuth';

interface BikeRentalBookingPageProps {
  vehicles: RentalVehicle[];
  initialVehicle: RentalVehicle;
  dateLocks: RentalDateLock[];
  offers: Offer[];
  settings: WebsiteSettings;
  initialStartDate?: string;
  initialReturnDate?: string;
  onBack: () => void;
  onBookingCreated: () => Promise<void>;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const DEFAULT_PICKUP_LOCATIONS = [
  'Anand Dham Ashram, Near Paidal Marg, Laxman Jhula, Rishikesh',
  'Tapovan Main Market, Rishikesh',
  'Ram Jhula Parking / Ghat Road, Rishikesh',
  'Rishikesh Railway Station / ISBT (Subject to Coordinator Approval)',
];

export function BikeRentalBookingPage({
  vehicles,
  initialVehicle,
  dateLocks,
  offers,
  settings,
  initialStartDate,
  initialReturnDate,
  onBack,
  onBookingCreated,
}: BikeRentalBookingPageProps) {
  const { notify } = useToast();
  const { isCustomerSignedIn, verifiedMobile10, customerProfile } = useCustomerAuth();
  const availableVehicles = useMemo(
    () => vehicles.filter((v) => v.active && v.availabilityStatus === 'available'),
    [vehicles]
  );

  const [selectedVehicleId, setSelectedVehicleId] = useState(initialVehicle.id);
  const vehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || initialVehicle,
    [vehicles, selectedVehicleId, initialVehicle]
  );

  // Customer Details
  const [customerName, setCustomerName] = useState(customerProfile?.name || '');
  const [mobile, setMobile] = useState(verifiedMobile10 || '');
  const [sameAsMobile, setSameAsMobile] = useState(true);
  const [whatsapp, setWhatsapp] = useState(verifiedMobile10 || '');

  useEffect(() => {
    if (isCustomerSignedIn && verifiedMobile10 && !mobile) {
      setMobile(verifiedMobile10);
      if (sameAsMobile) setWhatsapp(verifiedMobile10);
    }
    if (isCustomerSignedIn && customerProfile?.name && !customerName) {
      setCustomerName(customerProfile.name);
    }
  }, [isCustomerSignedIn, verifiedMobile10, customerProfile?.name, sameAsMobile]);
  const [email, setEmail] = useState('');
  const [riderAge, setRiderAge] = useState('22');
  const [currentAddress, setCurrentAddress] = useState('');

  // Vehicle Schedule
  const today = todayIsoDate();
  const resolvedStartDate = initialStartDate || today;
  const resolvedReturnDate =
    initialReturnDate && initialReturnDate >= resolvedStartDate
      ? initialReturnDate
      : addDaysIso(resolvedStartDate, 1);
  const [startDate, setStartDate] = useState(resolvedStartDate);
  const [startTime, setStartTime] = useState('09:00');
  const [returnDate, setReturnDate] = useState(resolvedReturnDate);
  const [returnTime, setReturnTime] = useState(
    resolvedReturnDate === resolvedStartDate ? '18:00' : '09:00'
  );
  const [billingMode, setBillingMode] = useState<'daily' | 'hourly'>('daily');
  const [pickupLocation, setPickupLocation] = useState(
    vehicle.pickupLocation || DEFAULT_PICKUP_LOCATIONS[0]
  );
  const [returnLocation, setReturnLocation] = useState(
    vehicle.pickupLocation || DEFAULT_PICKUP_LOCATIONS[0]
  );

  // Document Details
  const [drivingLicenceNumber, setDrivingLicenceNumber] = useState('');
  const [licenceFrontDoc, setLicenceFrontDoc] = useState<RentalUploadedDocDraft | null>(null);
  const [licenceBackDoc, setLicenceBackDoc] = useState<RentalUploadedDocDraft | null>(null);
  const [additionalIdType, setAdditionalIdType] = useState('Aadhaar Card');
  const [additionalIdNumber, setAdditionalIdNumber] = useState('');
  const [additionalIdDoc, setAdditionalIdDoc] = useState<RentalUploadedDocDraft | null>(null);
  const [livePhotoDoc, setLivePhotoDoc] = useState<RentalUploadedDocDraft | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);

  // Promo & Terms
  const [promoInput, setPromoInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<Offer | null>(null);
  const [agreedTerms, setAgreedTerms] = useState(false);

  // Submission & Confirmation State
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [idempotencyKey] = useState(
    () => `bike_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );
  const [pendingPrepared, setPendingPrepared] = useState<PrepareRentalResponse | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<RentalBookingRecord | null>(null);
  const [submittedPrepared, setSubmittedPrepared] = useState<PrepareRentalResponse | null>(null);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  // Locked dates for selected vehicle
  const vehicleLockedDates = useMemo(() => {
    return dateLocks
      .filter((l) => l.vehicleId === vehicle.id)
      .map((l) => l.date)
      .sort();
  }, [dateLocks, vehicle.id]);

  const selectedDateSpan = useMemo(
    () => enumerateRentalDateRange(startDate, returnDate),
    [startDate, returnDate]
  );

  const conflictingDates = useMemo(() => {
    const set = new Set(vehicleLockedDates);
    return selectedDateSpan.filter((d) => set.has(d));
  }, [selectedDateSpan, vehicleLockedDates]);

  // Automatic Live Rental Price Calculator (mirrors server logic exactly in UTC)
  const priceBreakdown = useMemo(() => {
    const startMs = Date.parse(`${startDate}T${startTime}:00Z`);
    const endMs = Date.parse(`${returnDate}T${returnTime}:00Z`);
    const validSpan = !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs;
    const durationHours = validSpan ? Math.max(1, Math.ceil((endMs - startMs) / (1000 * 60 * 60))) : 24;
    const durationDays = Math.max(1, Math.ceil(durationHours / 24));
    const canHourly = Boolean(vehicle.perHourPrice && vehicle.perHourPrice > 0 && durationHours <= 12);
    const activeMode: 'daily' | 'hourly' = billingMode === 'hourly' && canHourly ? 'hourly' : 'daily';

    const rentalCharges =
      activeMode === 'hourly'
        ? Math.round((vehicle.perHourPrice || 0) * durationHours)
        : Math.round((vehicle.perDayPrice || 0) * durationDays);
    const additionalCharges = Math.round(vehicle.additionalCharges || 0);

    let discountAmount = 0;
    if (appliedOffer && rentalCharges + additionalCharges >= appliedOffer.minBookingAmount) {
      discountAmount =
        appliedOffer.discountType === 'percentage'
          ? Math.round(((rentalCharges + additionalCharges) * Math.min(appliedOffer.discountValue, 90)) / 100)
          : Math.round(Math.min(appliedOffer.discountValue, rentalCharges + additionalCharges));
    }

    const netRental = Math.max(0, rentalCharges + additionalCharges - discountAmount);
    const securityDeposit = Math.round(vehicle.securityDeposit || 0);
    const totalRequired = netRental + securityDeposit;

    const advancePayment =
      settings.allowPartialPayment &&
      settings.advancePaymentPercent > 0 &&
      settings.advancePaymentPercent < 100 &&
      netRental > 0
        ? Math.max(1, Math.round((netRental * settings.advancePaymentPercent) / 100))
        : netRental;
    const remainingAmount = Math.max(0, totalRequired - advancePayment);

    return {
      validSpan,
      durationHours,
      durationDays,
      canHourly,
      activeMode,
      rentalCharges,
      additionalCharges,
      discountAmount,
      netRental,
      securityDeposit,
      totalRequired,
      advancePayment,
      remainingAmount,
    };
  }, [startDate, startTime, returnDate, returnTime, billingMode, vehicle, appliedOffer, settings]);

  const handleApplyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setAppliedOffer(null);
      return;
    }
    const matched = offers.find(
      (o) =>
        o.active &&
        o.code.toUpperCase() === code &&
        (o.applicableCategory === 'all' || o.applicableCategory === 'adventure')
    );
    if (!matched) {
      notify('Promo code is invalid or not active for bike rentals.', 'error');
      return;
    }
    if (priceBreakdown.rentalCharges + priceBreakdown.additionalCharges < matched.minBookingAmount) {
      notify(
        `Minimum rental order of ${formatINR(matched.minBookingAmount)} required for ${matched.code}.`,
        'error'
      );
      return;
    }
    setAppliedOffer(matched);
    notify(`Offer ${matched.code} applied to rental charges!`, 'success');
  };

  const handleUploadDoc = async (category: RentalDocumentCategory, file: File) => {
    setUploadingSlot(category);
    try {
      const processed = await compressPrivateDocument(file);
      const draft: RentalUploadedDocDraft = {
        docId: `rdoc_${category}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        category,
        fileName: processed.fileName,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        dataUrl: processed.dataUrl,
        rawFile: processed.rawFile,
      };
      if (category === 'driving_licence_front') setLicenceFrontDoc(draft);
      if (category === 'driving_licence_back') setLicenceBackDoc(draft);
      if (category === 'additional_id_proof') setAdditionalIdDoc(draft);
      if (category === 'customer_live_photo') setLivePhotoDoc(draft);
      notify(`${processed.fileName} validated & attached securely.`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Document upload failed.';
      notify(message, 'error');
      throw err;
    } finally {
      setUploadingSlot(null);
    }
  };

  const computeDocumentStatusSummary = (): string => {
    const parts: string[] = [];
    if (drivingLicenceNumber.trim()) {
      parts.push(`DL No: ${drivingLicenceNumber.trim().toUpperCase()}`);
    }
    if (licenceFrontDoc && licenceBackDoc) {
      parts.push('Front & Back Uploaded');
    } else if (licenceFrontDoc || licenceBackDoc) {
      parts.push('Partial Licence Image Uploaded');
    } else {
      parts.push('Original DL will be shown at Pickup');
    }
    if (additionalIdDoc) parts.push(`${additionalIdType} Uploaded`);
    if (livePhotoDoc) parts.push('Rider Photo Uploaded');
    return parts.join(' | ');
  };

  const handleProceedToPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanMobile = normalizeDigits(mobile);
    const cleanWhatsapp = normalizeDigits(sameAsMobile ? mobile : whatsapp);
    const parsedAge = Number(riderAge);

    if (customerName.trim().length < 2) {
      setFormError('Please enter your full name.');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (!/^[0-9]{10,15}$/.test(cleanMobile)) {
      setFormError('Please enter a valid 10-digit mobile number.');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (!/^[0-9]{10,15}$/.test(cleanWhatsapp)) {
      setFormError('Please enter a valid 10-digit WhatsApp number.');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (currentAddress.trim().length < 5) {
      setFormError('Please enter your current address or Rishikesh hotel/stay address (at least 5 characters).');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (Number.isNaN(parsedAge) || parsedAge < Math.max(18, vehicle.minAge) || parsedAge > 85) {
      setFormError(`Rider must be at least ${Math.max(18, vehicle.minAge)} years old to rent ${vehicle.name}.`);
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (!priceBreakdown.validSpan) {
      setFormError('Return date & time must be after pickup date & time.');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (conflictingDates.length > 0) {
      setFormError(
        `This vehicle is already booked/blocked on ${conflictingDates.map(formatDateReadable).join(', ')}. Please choose available dates.`
      );
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (vehicle.requiresDrivingLicence) {
      const cleanDl = drivingLicenceNumber.trim().replace(/[\s\-]/g, '');
      if (cleanDl.length < 6) {
        setFormError('Valid Driving Licence number is required for this vehicle.');
        window.scrollTo({ top: 120, behavior: 'smooth' });
        return;
      }
      if (!licenceFrontDoc || !licenceBackDoc) {
        setFormError('Please upload both Driving Licence Front and Back documents.');
        window.scrollTo({ top: 120, behavior: 'smooth' });
        return;
      }
    }
    if (vehicle.requiresAdditionalId && !additionalIdDoc) {
      setFormError('Please upload an Additional Valid Government ID Proof (Aadhaar / Passport / Voter ID).');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (vehicle.requiresLivePhoto && !livePhotoDoc) {
      setFormError('Please upload a recent/live photograph of the rider.');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }
    if (!agreedTerms) {
      setFormError('Please agree to the Bike Rental Terms & Security Deposit Refund Policy before continuing.');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }

    setPreparing(true);
    try {
      const prepared = await prepareBikeRentalBooking({
        vehicleId: vehicle.id,
        customerName: customerName.trim(),
        mobile: cleanMobile,
        whatsapp: cleanWhatsapp,
        currentAddress: currentAddress.trim(),
        riderAge: parsedAge,
        minAge: vehicle.minAge,
        startDate,
        startTime,
        returnDate,
        returnTime,
        billingMode: priceBreakdown.activeMode,
        perDayPrice: vehicle.perDayPrice,
        perHourPrice: vehicle.perHourPrice || 0,
        securityDeposit: vehicle.securityDeposit,
        additionalCharges: vehicle.additionalCharges || 0,
        requiresDrivingLicence: vehicle.requiresDrivingLicence,
        drivingLicenceNumber: drivingLicenceNumber.trim().toUpperCase(),
        unavailableDates: vehicleLockedDates,
        offer: appliedOffer,
        allowPartialPayment: settings.allowPartialPayment,
        advancePaymentPercent: settings.advancePaymentPercent,
        upiId: settings.upiId,
        upiDisplayName: settings.upiDisplayName,
        idempotencyKey,
      });

      setPendingPrepared(prepared);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg = formatUserFriendlyError(err, 'Unable to prepare bike rental booking right now.');
      setFormError(msg);
      notify(msg, 'error');
    } finally {
      setPreparing(false);
    }
  };

  const handleConfirmBikePayment = async () => {
    if (!pendingPrepared || submitting || submittedRecord) return;
    setFormError('');
    setSubmitting(true);
    try {
      const cleanMobile = normalizeDigits(mobile);
      const cleanWhatsapp = normalizeDigits(sameAsMobile ? mobile : whatsapp);
      const parsedAge = Number(riderAge);
      const docStatus = computeDocumentStatusSummary();
      const created = await submitBikeRentalBooking({
        prepared: pendingPrepared,
        vehicle,
        customerName: customerName.trim(),
        mobile: cleanMobile,
        whatsapp: cleanWhatsapp,
        email: email.trim(),
        currentAddress: currentAddress.trim(),
        riderAge: parsedAge,
        startDate,
        startTime,
        returnDate,
        returnTime,
        pickupLocation: pickupLocation.trim(),
        returnLocation: returnLocation.trim(),
        drivingLicenceNumber: drivingLicenceNumber.trim().toUpperCase(),
        licenceFrontDoc,
        licenceBackDoc,
        additionalIdType,
        additionalIdNumber: additionalIdNumber.trim(),
        additionalIdDoc,
        livePhotoDoc,
        documentStatus: docStatus,
        offerCode: appliedOffer?.code || '',
        agreedToRentalTerms: true,
      });

      setSubmittedPrepared(pendingPrepared);
      setSubmittedRecord(created.record);
      setPendingPrepared(null);
      await onBookingCreated();
      notify(`Bike Rental Request ${created.bookingId} submitted!`, 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg = formatUserFriendlyError(err, 'Unable to submit booking request. Please try again.');
      setFormError(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const preparedHindiMessage = useMemo(() => {
    if (!submittedRecord) return '';
    return buildHindiRentalWhatsAppMessage({
      customerName: submittedRecord.customerName,
      mobile: submittedRecord.mobile,
      vehicleName: submittedRecord.vehicleName,
      startDate: submittedRecord.startDate,
      startTime: submittedRecord.startTime,
      returnDate: submittedRecord.returnDate,
      returnTime: submittedRecord.returnTime,
      pickupLocation: submittedRecord.pickupLocation,
      returnLocation: submittedRecord.returnLocation,
      documentStatus: submittedRecord.documentStatus,
      rentalAmount: submittedRecord.rentalCharges,
      deposit: submittedRecord.securityDeposit,
      totalAmount: submittedRecord.totalRequired,
      bookingId: submittedRecord.bookingId,
    });
  }, [submittedRecord]);

  // =========================================================================
  // SUBMITTED STATE — HINDI WHATSAPP + TWO-APP CHOOSER + COLOURFUL PDFs
  // =========================================================================
  if (submittedRecord) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Bike &amp; Scooty Rental Fleet
        </button>

        <div className="page-fade bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Navy Celebration Header */}
          <div className="bg-gradient-to-r from-[#0B2545] via-[#134074] to-[#0B2545] text-white p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                    Booking Request Submitted
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold mt-0.5">
                    {submittedRecord.vehicleName}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-200 mt-1">
                    Booking ID:{' '}
                    <span className="font-mono-tabular font-bold text-[#F5B700]">
                      {submittedRecord.bookingId}
                    </span>{' '}
                    • Status: <strong>{submittedRecord.bookingStatus}</strong>
                  </p>
                </div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3 text-right shrink-0">
                <p className="text-[11px] text-slate-300">Total Required (Rental + Deposit)</p>
                <p className="font-mono-tabular text-2xl font-extrabold text-[#F5B700]">
                  {formatINR(submittedRecord.totalRequired)}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Explicit Manual Confirmation Notice */}
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-xs sm:text-sm text-amber-950">
              <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Admin Verification Pending — Automatic Confirmation Nahi Hoti</p>
                <p className="leading-relaxed">
                  Aapki bike booking request aur documents securely save ho gaye hain. Ab niche diye gaye button se WhatsApp par booking details bhejein. Hamari Rishikesh team aapke Driving Licence, availability aur payment verify karne ke baad aapki booking officially confirm karegi.
                </p>
              </div>
            </div>

            {/* Primary WhatsApp CTA opening Two-App Selector Modal */}
            <div className="rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-300 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                  Step 2: Instant WhatsApp Coordination
                </p>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B2545]">
                  WhatsApp se booking details bhejein
                </h2>
                <p className="text-xs text-slate-600">
                  WhatsApp ya WhatsApp Business chunein — poora Hindi message aapki booking details ke saath tayar hai.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWhatsAppModal(true)}
                className="inline-flex items-center justify-center gap-2 min-h-[52px] px-6 py-3 rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-white font-display font-bold text-sm shadow-md cursor-pointer shrink-0 transition"
              >
                <MessageCircle className="w-5 h-5" />
                Send on WhatsApp
              </button>
            </div>

            {/* Summary Breakdown & Optional UPI QR */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-5 space-y-2.5 text-sm">
                <h3 className="font-display font-bold text-[#0B2545] text-base">
                  Rental &amp; Deposit Breakdown
                </h3>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Pickup</span>
                  <span className="font-semibold text-[#0B2545]">
                    {formatDateReadable(submittedRecord.startDate)}, {formatTime12Hour(submittedRecord.startTime)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Return</span>
                  <span className="font-semibold text-[#0B2545]">
                    {formatDateReadable(submittedRecord.returnDate)}, {formatTime12Hour(submittedRecord.returnTime)}
                  </span>
                </div>
                <div className="pt-2 border-t border-blue-200/70 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Rental Charges</span>
                    <span className="font-mono-tabular font-bold">{formatINR(submittedRecord.rentalCharges)}</span>
                  </div>
                  {submittedRecord.additionalCharges > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Additional Charges</span>
                      <span className="font-mono-tabular font-bold">
                        {formatINR(submittedRecord.additionalCharges)}
                      </span>
                    </div>
                  )}
                  {submittedRecord.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount</span>
                      <span className="font-mono-tabular font-bold">
                        - {formatINR(submittedRecord.discountAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-amber-900 bg-amber-50 px-2.5 py-1.5 rounded-lg">
                    <span className="font-semibold">Refundable Security Deposit</span>
                    <span className="font-mono-tabular font-bold">
                      {formatINR(submittedRecord.securityDeposit)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-blue-200 text-sm font-bold text-[#0B2545]">
                    <span>Total Required</span>
                    <span className="font-mono-tabular">{formatINR(submittedRecord.totalRequired)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Advance Booking Payment</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatINR(submittedRecord.advancePayment)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Remaining at Pickup (incl. Deposit)</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatINR(submittedRecord.remainingAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Prepared Hindi Message Box or UPI QR */}
              <div className="rounded-2xl bg-[#F8FAFD] border border-slate-200 p-5 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#D99B16]">
                    Prepared Hindi Message
                  </p>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed max-h-48 overflow-y-auto">
                    {preparedHindiMessage}
                  </pre>
                </div>
                {submittedPrepared?.qrDataUrl && (
                  <div className="pt-3 border-t border-slate-200 flex items-center gap-3">
                    <img
                      src={submittedPrepared.qrDataUrl}
                      alt="Advance UPI QR Code"
                      className="w-20 h-20 rounded-xl border border-slate-200 bg-white p-1"
                    />
                    <div className="text-[11px] text-slate-600">
                      <p className="font-bold text-[#0B2545]">
                        Optional Advance UPI: {formatINR(submittedRecord.advancePayment)}
                      </p>
                      <p>Admin manually verifies every UPI payment before confirming.</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Branded Bike Rental PDFs */}
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <h3 className="font-display font-bold text-base text-[#0B2545] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#D99B16]" />
                Download &amp; Print Official Bike Rental PDFs
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    kind: 'rental_agreement' as const,
                    title: 'Rental Agreement PDF',
                    desc: 'Official contract with terms & signature lines',
                  },
                  {
                    kind: 'rental_request_receipt' as const,
                    title: 'Booking Request Slip',
                    desc: 'Pickup/return schedule & Booking ID',
                  },
                  {
                    kind: 'rental_invoice' as const,
                    title: 'Rental & Deposit Bill',
                    desc: 'Separate rental charges & deposit breakdown',
                  },
                ].map((tpl) => (
                  <div
                    key={tpl.kind}
                    className="rounded-2xl border border-slate-200 bg-[#F8FAFD] p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <p className="font-display font-bold text-sm text-[#0B2545]">{tpl.title}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{tpl.desc}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          generateBikeRentalPdf({
                            kind: tpl.kind,
                            booking: submittedRecord,
                            vehicle,
                            settings,
                            mode: 'download',
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          generateBikeRentalPdf({
                            kind: tpl.kind,
                            booking: submittedRecord,
                            vehicle,
                            settings,
                            mode: 'print',
                          })
                        }
                        className="inline-flex items-center justify-center min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-[#0B2545] text-xs font-bold hover:bg-slate-50 cursor-pointer"
                        aria-label={`Print ${tpl.title}`}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {showWhatsAppModal && (
          <WhatsAppAppSelectorModal
            phoneNumber={settings.whatsappNumber}
            message={preparedHindiMessage}
            onClose={() => setShowWhatsAppModal(false)}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // STEP 2: ANIMATED UPI QR PAYMENT & "I HAVE PAID" CONFIRMATION
  // =========================================================================
  if (pendingPrepared && !submittedRecord) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-5">
        <button
          type="button"
          onClick={() => setPendingPrepared(null)}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Edit Rider &amp; Rental Details
        </button>

        <PremiumPaymentView
          bookingId={pendingPrepared.bookingId}
          customerName={customerName.trim()}
          serviceTitle={vehicle.name}
          subTitle={`${vehicle.brand} ${vehicle.model} • ${
            pendingPrepared.billingMode === 'hourly'
              ? `${pendingPrepared.durationHours} hrs`
              : `${pendingPrepared.durationDays} day${pendingPrepared.durationDays > 1 ? 's' : ''}`
          }`}
          dateSummary={`${formatDateReadable(startDate)} (${formatTime12Hour(startTime)}) → ${formatDateReadable(returnDate)} (${formatTime12Hour(returnTime)})`}
          totalAmount={pendingPrepared.totalRequired}
          payableNowAmount={pendingPrepared.advancePayment}
          remainingAmount={pendingPrepared.remainingAmount}
          securityDeposit={pendingPrepared.securityDeposit}
          upiId={settings.upiId}
          upiDisplayName={settings.upiDisplayName}
          qrDataUrl={pendingPrepared.qrDataUrl}
          customQrImageUrl={settings.customQrImageUrl}
          paymentInstructions={settings.paymentInstructions}
          isInquiryOnly={pendingPrepared.advancePayment <= 0}
          submitting={submitting}
          submitted={false}
          error={formError}
          onBack={() => setPendingPrepared(null)}
          onConfirmPaid={() => void handleConfirmBikePayment()}
        />
      </div>
    );
  }

  // =========================================================================
  // DEDICATED BIKE RENTAL BOOKING FORM + LIVE AUTOMATIC CALCULATOR
  // =========================================================================
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#0B2545] hover:text-[#D99B16] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Bike &amp; Scooty Rental
        </button>
        <p className="text-xs font-semibold text-slate-500">
          {VEHICLE_CATEGORY_LABELS[vehicle.category]} · Min Rider Age {Math.max(18, vehicle.minAge)}+ yrs
        </p>
      </div>

      {/* Vehicle Highlight Strip */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center gap-5 shadow-2xs">
        <div className="w-full md:w-52 aspect-[4/3] rounded-2xl overflow-hidden bg-slate-100 shrink-0">
          <SafeImage
            src={vehicle.images?.[0]}
            alt={vehicle.name}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex-1 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#D99B16]">
            {vehicle.brand} · {vehicle.model}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
            Book {vehicle.name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <HardHat className="w-3.5 h-3.5 text-[#D99B16]" />
              {vehicle.helmetAvailability}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Fuel className="w-3.5 h-3.5 text-[#0B2545]" />
              {vehicle.fuelPolicy}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#D99B16]" />
              {vehicle.pickupLocation}
            </span>
          </div>
        </div>
        <div className="w-full md:w-auto flex md:flex-col items-center md:items-end justify-between border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 shrink-0">
          <div>
            <p className="text-[11px] text-slate-500">Daily Tariff</p>
            <p className="font-mono-tabular text-2xl font-extrabold text-[#0B2545]">
              {vehicle.perDayPrice > 0 ? `${formatINR(vehicle.perDayPrice)}/day` : 'On Request'}
            </p>
          </div>
          <p className="text-xs font-semibold text-amber-800 mt-1">
            Refundable Deposit: {formatINR(vehicle.securityDeposit)}
          </p>
        </div>
      </div>

      <form noValidate onSubmit={(e) => void handleProceedToPayment(e)} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: CUSTOMER + SCHEDULE + DOCUMENTS + TERMS */}
        <div className="lg:col-span-7 space-y-6">
          {formError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs sm:text-sm text-rose-900">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* 1. CUSTOMER DETAILS */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <h2 className="font-display text-lg font-bold text-[#0B2545]">
              1. Customer Details (ग्राहक की जानकारी)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Full Name (As per Driving Licence) *
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter rider's full name"
                  maxLength={120}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:border-[#0B2545] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => {
                    setMobile(e.target.value);
                    if (sameAsMobile) setWhatsapp(e.target.value);
                  }}
                  placeholder="10-digit mobile number"
                  maxLength={15}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl focus:border-[#0B2545] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">WhatsApp Number *</label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sameAsMobile}
                      onChange={(e) => {
                        setSameAsMobile(e.target.checked);
                        if (e.target.checked) setWhatsapp(mobile);
                      }}
                      className="accent-[#0B2545]"
                    />
                    Same as Mobile
                  </label>
                </div>
                <input
                  type="tel"
                  required
                  disabled={sameAsMobile}
                  value={sameAsMobile ? mobile : whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="10-digit WhatsApp number"
                  maxLength={15}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl disabled:bg-slate-50 focus:border-[#0B2545] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rider Age (Min {Math.max(18, vehicle.minAge)} yrs) *
                </label>
                <input
                  type="number"
                  required
                  min={Math.max(18, vehicle.minAge)}
                  max={85}
                  value={riderAge}
                  onChange={(e) => setRiderAge(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl focus:border-[#0B2545] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  maxLength={160}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:border-[#0B2545] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Current Address / Hotel or Ashram Stay in Rishikesh *
                </label>
                <textarea
                  rows={2}
                  required
                  value={currentAddress}
                  onChange={(e) => setCurrentAddress(e.target.value)}
                  placeholder="Enter home address or current Rishikesh stay location"
                  maxLength={400}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:border-[#0B2545] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* 2. VEHICLE & RENTAL DATES */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#0B2545]">
                2. Vehicle &amp; Rental Dates (वाहन और तारीखें)
              </h2>
              {priceBreakdown.canHourly && (
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setBillingMode('daily')}
                    className={`px-3 py-1 rounded-lg cursor-pointer ${
                      billingMode === 'daily' ? 'bg-[#0B2545] text-white' : 'text-slate-600'
                    }`}
                  >
                    Per Day ({formatINR(vehicle.perDayPrice)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingMode('hourly')}
                    className={`px-3 py-1 rounded-lg cursor-pointer ${
                      billingMode === 'hourly' ? 'bg-[#0B2545] text-white' : 'text-slate-600'
                    }`}
                  >
                    Per Hour ({formatINR(vehicle.perHourPrice || 0)})
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Selected Vehicle *
              </label>
              <select
                value={selectedVehicleId}
                onChange={(e) => {
                  const next = vehicles.find((v) => v.id === e.target.value);
                  setSelectedVehicleId(e.target.value);
                  if (next?.pickupLocation) {
                    setPickupLocation(next.pickupLocation);
                    setReturnLocation(next.pickupLocation);
                  }
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl font-semibold text-[#0B2545]"
              >
                {(availableVehicles.length > 0 ? availableVehicles : vehicles).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.brand}) — {formatINR(v.perDayPrice)}/day • Deposit {formatINR(v.securityDeposit)}
                  </option>
                ))}
              </select>
            </div>

            {vehicleLockedDates.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-[#EFF6FF] border border-blue-200 text-xs text-[#0B2545]">
                <p className="font-bold flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#D99B16]" />
                  Already Booked / Blocked Dates for {vehicle.name}:
                </p>
                <p className="mt-1 font-mono-tabular text-slate-700 leading-relaxed">
                  {vehicleLockedDates.slice(0, 14).map(formatDateReadable).join(' · ')}
                  {vehicleLockedDates.length > 14 ? ` (+${vehicleLockedDates.length - 14} more)` : ''}
                </p>
              </div>
            )}

            {conflictingDates.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-semibold">
                Selected dates overlap with booked/blocked dates ({conflictingDates.map(formatDateReadable).join(', ')}). Please pick open dates or switch to another available ride.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rental Start Date (लेने की तारीख) *
                </label>
                <input
                  type="date"
                  required
                  min={today}
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    if (returnDate < nextStart) {
                      setReturnDate(nextStart);
                      if (returnTime <= startTime) setReturnTime('18:00');
                    } else if (returnDate === nextStart && returnTime <= startTime) {
                      setReturnTime('18:00');
                    }
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rental Start Time (लेने का समय) *
                </label>
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rental Return Date (वापस करने की तारीख) *
                </label>
                <input
                  type="date"
                  required
                  min={startDate || today}
                  value={returnDate}
                  onChange={(e) => {
                    const nextReturn = e.target.value;
                    setReturnDate(nextReturn);
                    if (nextReturn === startDate && returnTime <= startTime) {
                      setReturnTime('18:00');
                    }
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rental Return Time (वापस करने का समय) *
                </label>
                <input
                  type="time"
                  required
                  value={returnTime}
                  onChange={(e) => setReturnTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Pickup Location (पिकअप लोकेशन) *
                </label>
                <input
                  type="text"
                  required
                  list="pickup-suggestions"
                  value={pickupLocation}
                  onChange={(e) => setPickupLocation(e.target.value)}
                  maxLength={250}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                />
                <datalist id="pickup-suggestions">
                  {DEFAULT_PICKUP_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Return Location (वापसी लोकेशन) *
                </label>
                <input
                  type="text"
                  required
                  list="pickup-suggestions"
                  value={returnLocation}
                  onChange={(e) => setReturnLocation(e.target.value)}
                  maxLength={250}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
            </div>
          </section>

          {/* 3. DOCUMENT DETAILS (PRIVATELY STORED FOR ADMIN ONLY) */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B2545]">
                  3. Driving Licence &amp; Verification Documents
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Uploaded documents are stored in our private admin vault and are never shown publicly.
                </p>
              </div>
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-1" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Driving Licence Number {vehicle.requiresDrivingLicence ? '*' : '(Optional)'}
                </label>
                <input
                  type="text"
                  required={vehicle.requiresDrivingLicence}
                  value={drivingLicenceNumber}
                  onChange={(e) => setDrivingLicenceNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. UK07 20220012345"
                  maxLength={40}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular uppercase border border-slate-300 rounded-xl"
                />
              </div>

              {/* DL Front — 20 MB FileUploadField */}
              <div className="sm:col-span-2">
                <FileUploadField
                  label="Driving Licence — Front"
                  hindiHint="ड्राइविंग लाइसेंस आगे का फोटो"
                  required={vehicle.requiresDrivingLicence}
                  value={licenceFrontDoc}
                  onSelectFile={(file) => handleUploadDoc('driving_licence_front', file)}
                  onRemove={() => setLicenceFrontDoc(null)}
                  disabled={uploadingSlot === 'driving_licence_front'}
                />
              </div>

              {/* DL Back — 20 MB FileUploadField */}
              <div className="sm:col-span-2">
                <FileUploadField
                  label="Driving Licence — Back"
                  hindiHint="ड्राइविंग लाइसेंस पीछे का फोटो"
                  required={vehicle.requiresDrivingLicence}
                  value={licenceBackDoc}
                  onSelectFile={(file) => handleUploadDoc('driving_licence_back', file)}
                  onRemove={() => setLicenceBackDoc(null)}
                  disabled={uploadingSlot === 'driving_licence_back'}
                />
              </div>

              {/* Additional Valid ID Proof */}
              <div className="sm:col-span-2 p-4 rounded-2xl border border-slate-200 bg-[#F8FAFD] space-y-3">
                <p className="text-xs font-bold text-[#0B2545]">
                  Additional Valid Government ID Proof{' '}
                  {vehicle.requiresAdditionalId ? '(Required) *' : '(Optional)'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={additionalIdType}
                    onChange={(e) => setAdditionalIdType(e.target.value)}
                    className="min-h-[42px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl"
                  >
                    <option value="Aadhaar Card">Aadhaar Card</option>
                    <option value="Passport">Passport</option>
                    <option value="Voter ID">Voter ID</option>
                    <option value="PAN Card">PAN Card</option>
                  </select>
                  <input
                    type="text"
                    value={additionalIdNumber}
                    onChange={(e) => setAdditionalIdNumber(e.target.value)}
                    placeholder="ID Number (optional)"
                    maxLength={60}
                    className="min-h-[42px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl"
                  />
                </div>
                <FileUploadField
                  label={`Upload ${additionalIdType}`}
                  required={vehicle.requiresAdditionalId}
                  value={additionalIdDoc}
                  onSelectFile={(file) => handleUploadDoc('additional_id_proof', file)}
                  onRemove={() => setAdditionalIdDoc(null)}
                  disabled={uploadingSlot === 'additional_id_proof'}
                />
              </div>

              {/* Customer Live / Recent Photograph */}
              <div className="sm:col-span-2">
                <FileUploadField
                  label="Customer Live / Recent Photograph"
                  hindiHint="ताज़ा फोटो / सेल्फी"
                  helperText="Clear recent photo for faster handover at Laxman Jhula (JPG, PNG, WEBP up to 20 MB)"
                  required={vehicle.requiresLivePhoto}
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  value={livePhotoDoc}
                  onSelectFile={(file) => handleUploadDoc('customer_live_photo', file)}
                  onRemove={() => setLivePhotoDoc(null)}
                  disabled={uploadingSlot === 'customer_live_photo'}
                />
              </div>
            </div>
          </section>

          {/* 4. RENTAL TERMS & DEPOSIT POLICY AGREEMENT */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <h2 className="font-display text-lg font-bold text-[#0B2545]">
              4. Rental Agreement &amp; Security Deposit Policy
            </h2>
            <div className="rounded-2xl bg-[#F8FAFD] border border-slate-200 p-4 text-xs text-slate-700 whitespace-pre-line leading-relaxed max-h-44 overflow-y-auto">
              {vehicle.rentalTerms || DEFAULT_RENTAL_TERMS}
            </div>
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-950 leading-relaxed">
              <p className="font-bold mb-1">Security Deposit Refund Policy:</p>
              <p>{vehicle.depositRefundPolicy || DEFAULT_DEPOSIT_REFUND_POLICY}</p>
            </div>
            <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#EFF6FF] border border-blue-200 cursor-pointer">
              <input
                type="checkbox"
                checked={agreedTerms}
                onChange={(e) => setAgreedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#0B2545] shrink-0"
              />
              <span className="text-xs sm:text-sm font-semibold text-[#0B2545] leading-snug">
                I confirm my Driving Licence is valid, I meet the age requirements, and I agree to the RIDDHI SIDDHI YATRA CLUB Bike Rental Terms &amp; Security Deposit Refund Policy. *
              </span>
            </label>
          </section>
        </div>

        {/* RIGHT STICKY COLUMN: AUTOMATIC RENTAL PRICE CALCULATOR */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="bg-[#0B2545] text-white p-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                Automatic Rental Price Calculator
              </p>
              <h3 className="font-display text-xl font-bold mt-1">{vehicle.name}</h3>
              <p className="text-xs text-slate-300 mt-1 inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#F5B700]" />
                {priceBreakdown.validSpan
                  ? priceBreakdown.activeMode === 'hourly'
                    ? `${priceBreakdown.durationHours} Hour${priceBreakdown.durationHours > 1 ? 's' : ''} (Hourly Rate)`
                    : `${priceBreakdown.durationDays} Day${priceBreakdown.durationDays > 1 ? 's' : ''} (${priceBreakdown.durationHours} hrs)`
                  : 'Select valid return time'}
              </p>
            </div>

            <div className="p-5 space-y-4">
              {/* Promo Code Input */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="Promo code (optional)"
                    maxLength={30}
                    className="w-full min-h-[40px] pl-8 pr-3 py-1.5 text-xs font-mono-tabular uppercase border border-slate-300 rounded-xl"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B2545] cursor-pointer"
                >
                  Apply
                </button>
              </div>

              {/* Itemized Breakdown */}
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between text-slate-700">
                  <span>
                    Rental Charges (
                    {priceBreakdown.activeMode === 'hourly'
                      ? `${formatINR(vehicle.perHourPrice || 0)} × ${priceBreakdown.durationHours}h`
                      : `${formatINR(vehicle.perDayPrice)} × ${priceBreakdown.durationDays}d`}
                    )
                  </span>
                  <span className="font-mono-tabular font-bold text-[#0B2545]">
                    {formatINR(priceBreakdown.rentalCharges)}
                  </span>
                </div>

                {priceBreakdown.additionalCharges > 0 && (
                  <div className="flex justify-between text-slate-700">
                    <span>Additional Charges</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatINR(priceBreakdown.additionalCharges)}
                    </span>
                  </div>
                )}

                {priceBreakdown.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Discount ({appliedOffer?.code})</span>
                    <span className="font-mono-tabular">- {formatINR(priceBreakdown.discountAmount)}</span>
                  </div>
                )}

                {/* Security Deposit STRICTLY SEPARATED from Rental Income */}
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-1">
                  <div className="flex justify-between items-center text-amber-950 font-bold">
                    <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm">
                      <IndianRupee className="w-4 h-4 text-amber-700" />
                      Security Deposit (Refundable)
                    </span>
                    <span className="font-mono-tabular text-base">
                      {formatINR(priceBreakdown.securityDeposit)}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900">
                    Kept separately from rental charges — 100% refundable upon safe, on-time vehicle return.
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline">
                  <span className="font-display font-bold text-base text-[#0B2545]">
                    Total Required
                  </span>
                  <span className="font-mono-tabular text-2xl font-extrabold text-[#0B2545]">
                    {formatINR(priceBreakdown.totalRequired)}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Advance Booking Amount</span>
                    <span className="font-mono-tabular font-bold text-[#0B2545]">
                      {formatINR(priceBreakdown.advancePayment)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Remaining Amount (at Pickup)</span>
                    <span className="font-mono-tabular font-bold text-[#0B2545]">
                      {formatINR(priceBreakdown.remainingAmount)}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={preparing || conflictingDates.length > 0 || !priceBreakdown.validSpan}
                className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#F5B700] hover:bg-[#ffca2c] disabled:opacity-50 text-[#0B2545] font-display font-extrabold text-sm shadow-sm cursor-pointer transition"
              >
                {preparing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Verifying Availability &amp; Generating QR...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Proceed to UPI Payment &amp; Confirmation
                  </>
                )}
              </button>

              <p className="text-[11px] text-center text-slate-500 leading-relaxed">
                Next step: Scan dynamic UPI QR, tap &ldquo;I HAVE PAID&rdquo;, send pre-filled Hindi details on WhatsApp &amp; download Rental Agreement PDF.
              </p>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
