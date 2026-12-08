import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  BookingLookupRecord,
  BookingRecord,
  DocumentCategory,
  Offer,
  PricingUnit,
  UploadedDocDraft,
  WebsiteSettings,
} from '../types/models';

export const ALLOWED_UPLOAD_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
] as const;

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB max per file (documents & images)
export const MAX_VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB max per admin homepage video

const BLOCKED_CLIENT_EXTENSIONS = new Set([
  '.exe', '.msi', '.bat', '.cmd', '.sh', '.ps1', '.js', '.mjs', '.cjs',
  '.html', '.htm', '.svg', '.php', '.py', '.rb', '.jar', '.apk', '.dll',
  '.scr', '.com', '.vbs', '.hta', '.pif', '.cpl',
]);

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function readFileHeaderBase64(file: File, byteCount = 32): Promise<string> {
  const slice = file.slice(0, byteCount);
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Validates file extension, MIME type, size limit (20 MB docs/images, 200 MB admin videos),
 * and verifies magic bytes with the backend `/api/uploads/validate` security gate.
 */
export async function validateFileClientAndServer(
  file: File,
  purpose: 'customer_document' | 'public_image' | 'admin_video'
): Promise<void> {
  const lowerName = (file.name || '').toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
  if (BLOCKED_CLIENT_EXTENSIONS.has(ext) || lowerName.includes('.exe.') || lowerName.includes('.php.')) {
    throw new Error('Executable, script, and HTML files are blocked for security.');
  }

  const maxBytes = purpose === 'admin_video' ? MAX_VIDEO_UPLOAD_BYTES : MAX_UPLOAD_BYTES;
  const maxLabel = purpose === 'admin_video' ? '200 MB' : '20 MB';
  if (file.size <= 0) {
    throw new Error('Selected file is empty. Please choose a valid file.');
  }
  if (file.size > maxBytes) {
    throw new Error(`File size (${formatFileSize(file.size)}) exceeds the ${maxLabel} maximum limit.`);
  }

  const allowedTypes: readonly string[] =
    purpose === 'admin_video'
      ? ALLOWED_VIDEO_MIME_TYPES
      : purpose === 'public_image'
        ? ALLOWED_IMAGE_MIME_TYPES
        : ALLOWED_UPLOAD_MIME_TYPES;

  if (!allowedTypes.includes(file.type)) {
    const label =
      purpose === 'admin_video'
        ? 'MP4 or WEBM video'
        : purpose === 'public_image'
          ? 'JPG, JPEG, PNG, or WEBP image'
          : 'PDF, JPG, JPEG, PNG, or WEBP file';
    throw new Error(`Unsupported file format. Please select a ${label}.`);
  }

  const headerBase64 = await readFileHeaderBase64(file, 32);
  const res = await fetch('/api/uploads/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name.slice(0, 180),
      mimeType: file.type,
      sizeBytes: file.size,
      purpose,
      headerBase64,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { valid?: boolean; error?: string };
  if (!res.ok || !data.valid) {
    throw new Error(data.error || 'File failed security validation. Please select a valid file.');
  }
}

export function readVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      URL.revokeObjectURL(url);
      resolve(Math.max(0, Math.min(3600, duration)));
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    video.src = url;
  });
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount)));
}

export function pricingUnitLabel(unit: PricingUnit): string {
  switch (unit) {
    case 'per_person':
      return 'per person';
    case 'per_day':
      return 'per day';
    case 'per_package':
      return 'per package';
    case 'per_hour':
      return 'per hour';
    case 'service_charge':
      return 'service charge';
    default:
      return '';
  }
}

export function calculateRentalDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 1;
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, Math.min(90, diff + 1));
}

export function calculateBookingPrice(params: {
  unitPrice: number;
  additionalCharges: number;
  pricingUnit: PricingUnit;
  adults: number;
  children: number;
  rentalDays: number;
  offer?: Offer | null;
  advancePercent: number;
  allowPartialPayment: boolean;
  paymentOption: 'full' | 'advance' | 'inquiry';
}) {
  const totalGuests = Math.max(1, params.adults + params.children);
  let subtotal = 0;

  if (params.pricingUnit === 'per_person') {
    subtotal = Math.round(params.unitPrice * totalGuests);
  } else if (params.pricingUnit === 'per_day') {
    subtotal = Math.round(params.unitPrice * Math.max(1, params.rentalDays) * Math.max(1, params.adults));
  } else if (params.pricingUnit === 'per_hour') {
    subtotal = Math.round(params.unitPrice * Math.max(1, params.rentalDays));
  } else {
    subtotal = Math.round(params.unitPrice);
  }

  const additionalCharges = Math.round(Math.max(0, params.additionalCharges));
  let discountAmount = 0;
  if (params.offer && params.offer.active) {
    const gross = subtotal + additionalCharges;
    if (gross >= params.offer.minBookingAmount) {
      if (params.offer.discountType === 'percentage') {
        discountAmount = Math.round((gross * Math.min(params.offer.discountValue, 90)) / 100);
      } else {
        discountAmount = Math.round(Math.min(params.offer.discountValue, gross));
      }
    }
  }

  const totalAmount = Math.max(0, subtotal + additionalCharges - discountAmount);
  let payableNowAmount = totalAmount;
  if (totalAmount === 0 || params.paymentOption === 'inquiry') {
    payableNowAmount = 0;
  } else if (
    params.paymentOption === 'advance' &&
    params.allowPartialPayment &&
    params.advancePercent > 0 &&
    params.advancePercent < 100
  ) {
    payableNowAmount = Math.max(1, Math.round((totalAmount * params.advancePercent) / 100));
  }

  return {
    subtotal,
    additionalCharges,
    discountAmount,
    totalAmount,
    payableNowAmount,
  };
}

export function buildWhatsAppLink(whatsappNumber: string, customMessage?: string): string {
  const digits = whatsappNumber.replace(/\D/g, '');
  const withCountry = digits.length === 10 ? `91${digits}` : digits;
  const message =
    customMessage ||
    'Hello Riddhi Siddhi Yatra Club, I want information about your travel and adventure services.';
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(message)}`;
}

export function buildTelLink(callNumber: string): string {
  const digits = callNumber.replace(/\D/g, '');
  return `tel:${digits.length === 10 ? `+91${digits}` : digits}`;
}

export function isValidImageSrc(src?: string): boolean {
  if (!src) return false;
  return (
    src.startsWith('/') ||
    src.startsWith('https://') ||
    src.startsWith('http://') ||
    src.startsWith('data:image/')
  );
}

/**
 * Validates file type/size (up to 20 MB via client + backend magic-byte check) and prepares
 * a secure customer document draft. Images keep a compressed preview fallback + raw File for Storage;
 * PDFs up to 20 MB upload cleanly to Firebase Storage (with inline fallback for PDFs <= 450 KB).
 */
export async function prepareDocumentUpload(
  file: File,
  category: DocumentCategory
): Promise<UploadedDocDraft> {
  await validateFileClientAndServer(file, 'customer_document');

  const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  if (file.type === 'application/pdf') {
    const dataUrl = file.size <= 450 * 1024 ? await readFileAsDataUrl(file) : undefined;
    return {
      docId,
      category,
      fileName: file.name.slice(0, 150),
      mimeType: 'application/pdf',
      sizeBytes: file.size,
      dataUrl,
      rawFile: file,
    };
  }

  // Compress image onto a bounded canvas so it stays crisp and strictly below Firestore's 700k char rule
  const dataUrl = await compressImageToDataUrl(file, 1100, 0.78);
  return {
    docId,
    category,
    fileName: file.name.slice(0, 150),
    mimeType: file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
    sizeBytes: file.size,
    dataUrl,
    rawFile: file,
  };
}

export async function compressPublicImage(file: File): Promise<string> {
  await validateFileClientAndServer(file, 'public_image');
  return compressImageToDataUrl(file, 1400, 0.8);
}

export function normalizeDigits(value: string): string {
  return String(value || '').replace(/\D/g, '');
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function compressPrivateDocument(file: File): Promise<{
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  sizeBytes: number;
  dataUrl?: string;
  rawFile: File;
}> {
  await validateFileClientAndServer(file, 'customer_document');

  if (file.type === 'application/pdf') {
    const dataUrl = file.size <= 450 * 1024 ? await readFileAsDataUrl(file) : undefined;
    return {
      fileName: file.name.slice(0, 150),
      mimeType: 'application/pdf',
      sizeBytes: file.size,
      dataUrl,
      rawFile: file,
    };
  }
  const dataUrl = await compressImageToDataUrl(file, 1100, 0.78);
  return {
    fileName: file.name.slice(0, 150),
    mimeType: file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
    sizeBytes: file.size,
    dataUrl,
    rawFile: file,
  };
}

export interface DetectedBannerImage {
  dataUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
}

/**
 * Reads natural pixel dimensions of any image URL (used when admin pastes an external banner URL).
 */
export function readImageDimensionsFromUrl(
  imageUrl: string
): Promise<{ width: number; height: number; aspectRatio: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const width = Math.max(50, img.naturalWidth || 1200);
      const height = Math.max(50, img.naturalHeight || 500);
      resolve({
        width,
        height,
        aspectRatio: Number((width / height).toFixed(4)),
      });
    };
    img.onerror = () => reject(new Error('Could not load image from the provided URL.'));
    img.src = imageUrl;
  });
}

/**
 * Detects exact natural width, height, and aspect ratio of ANY uploaded banner image
 * (1920x600, 1600x500, 1080x1080, 1080x1920, etc.) and compresses without EVER cropping or distorting.
 */
export async function prepareBannerImageUpload(file: File): Promise<DetectedBannerImage> {
  await validateFileClientAndServer(file, 'public_image');

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const naturalWidth = Math.max(50, img.naturalWidth || img.width);
        const naturalHeight = Math.max(50, img.naturalHeight || img.height);
        const aspectRatio = Number((naturalWidth / naturalHeight).toFixed(4));

        // Preserve exact aspect ratio while scaling down only if very large so Firestore stays fast & under 700KB
        let targetW = naturalWidth;
        let targetH = naturalHeight;
        const maxSide = 1920;
        if (targetW > maxSide || targetH > maxSide) {
          const ratio = Math.min(maxSide / targetW, maxSide / targetH);
          targetW = Math.max(50, Math.round(targetW * ratio));
          targetH = Math.max(50, Math.round(targetH * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Unable to process banner image.'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const mime = file.type === 'image/png' ? 'image/jpeg' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        let output = canvas.toDataURL(mime, 0.84);
        if (output.length > 660000) {
          output = canvas.toDataURL('image/jpeg', 0.68);
        }
        if (output.length > 660000) {
          // One more proportional resize step while keeping exact naturalWidth/naturalHeight metadata
          const shrink = Math.sqrt(600000 / output.length);
          canvas.width = Math.max(50, Math.round(targetW * shrink));
          canvas.height = Math.max(50, Math.round(targetH * shrink));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          output = canvas.toDataURL('image/jpeg', 0.65);
        }

        URL.revokeObjectURL(objectUrl);
        resolve({
          dataUrl: output,
          width: naturalWidth,
          height: naturalHeight,
          aspectRatio,
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode the selected banner image.'));
    };
    img.src = objectUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function compressImageToDataUrl(file: File, maxDimension: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Image processing failed.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let output = canvas.toDataURL('image/jpeg', quality);
        if (output.length > 650000) {
          output = canvas.toDataURL('image/jpeg', 0.55);
        }
        URL.revokeObjectURL(objectUrl);
        resolve(output);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image file.'));
    };
    img.src = objectUrl;
  });
}

export function formatFirestoreDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }
  return '—';
}

export function downloadBookingReceiptPdf(
  booking: BookingRecord | BookingLookupRecord,
  settings: WebsiteSettings
) {
  const doc = new jsPDF();
  const customerName = 'customerName' in booking ? booking.customerName : booking.customerDisplayName;
  const guests = 'guestCount' in booking ? booking.guestCount : booking.adults + booking.children;

  // Header band
  doc.setFillColor(11, 79, 108);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(settings.businessName, 14, 16);
  doc.setFontSize(10);
  doc.text(settings.tagline, 14, 23);
  doc.text(`WhatsApp: ${settings.whatsappNumber}  |  Call: ${settings.callNumber}`, 14, 30);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(14);
  doc.text(
    booking.bookingStatus === 'Booking Confirmed' || booking.bookingStatus === 'Service Completed'
      ? 'OFFICIAL BOOKING CONFIRMATION RECEIPT'
      : 'BOOKING SUMMARY & SUBMISSION SLIP',
    14,
    48
  );

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated on: ${new Date().toLocaleString('en-IN')}`, 14, 55);

  const rows: [string, string][] = [
    ['Booking ID', booking.bookingId],
    ['Customer Name', customerName],
    ['Selected Service', booking.serviceName],
    ['Package', booking.packageName || 'Standard'],
    ['Booking Date', booking.endDate ? `${booking.bookingDate} to ${booking.endDate}` : booking.bookingDate],
    ['Travellers / Units', String(guests)],
    ['Total Amount', booking.totalAmount > 0 ? formatINR(booking.totalAmount) : 'To be confirmed by desk'],
    ['Payable / Paid Amount', booking.payableNowAmount > 0 ? formatINR(booking.payableNowAmount) : 'Pending quote'],
    ['Payment Status', booking.paymentStatus],
    ['Booking Status', booking.bookingStatus],
  ];

  autoTable(doc, {
    startY: 62,
    head: [['Field', 'Details']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [11, 79, 108], textColor: 255 },
    styles: { fontSize: 10, cellPadding: 4 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 165;
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    booking.paymentStatus === 'Payment Verified'
      ? 'Payment has been verified by Riddhi Siddhi Yatra Club. Please carry this receipt and required ID proof.'
      : 'Note: Payment verification is pending manual confirmation by our Rishikesh desk. Track status anytime using your Booking ID & mobile number.',
    14,
    finalY + 12,
    { maxWidth: 180 }
  );
  doc.text(`Address: ${settings.address}`, 14, finalY + 28, { maxWidth: 180 });
  doc.text(`Email: ${settings.email}`, 14, finalY + 35);

  doc.save(`${booking.bookingId}_receipt.pdf`);
}

export function exportBookingsCsv(bookings: BookingRecord[], reportLabel: string) {
  const headers = [
    'Booking ID',
    'Date',
    'Customer Name',
    'Mobile',
    'Service',
    'Package',
    'Guests',
    'Subtotal (INR)',
    'Additional Charges (INR)',
    'Discount (INR)',
    'Total (INR)',
    'Payable Now (INR)',
    'Payment Status',
    'Booking Status',
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const lines = [
    headers.map(escapeCsv).join(','),
    ...bookings.map((b) =>
      [
        b.bookingId,
        b.bookingDate,
        b.customerName,
        b.mobile,
        b.serviceName,
        b.packageName || 'Standard',
        b.adults + b.children,
        b.subtotal,
        b.additionalCharges,
        b.discountAmount,
        b.totalAmount,
        b.payableNowAmount,
        b.paymentStatus,
        b.bookingStatus,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `riddhi_siddhi_${reportLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${new Date()
    .toISOString()
    .slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportBookingsReportPdf(
  bookings: BookingRecord[],
  reportTitle: string,
  settings: WebsiteSettings
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFillColor(11, 79, 108);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text(`${settings.businessName} — ${reportTitle}`, 14, 16);
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, 230, 16);

  const verifiedRevenue = bookings
    .filter((b) => b.paymentStatus === 'Payment Verified')
    .reduce((sum, b) => sum + b.payableNowAmount, 0);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(
    `Records: ${bookings.length}   |   Verified Payment Revenue: ${formatINR(verifiedRevenue)}`,
    14,
    34
  );

  autoTable(doc, {
    startY: 40,
    head: [
      ['Booking ID', 'Date', 'Customer', 'Mobile', 'Service', 'Guests', 'Total', 'Payment Status', 'Booking Status'],
    ],
    body: bookings.map((b) => [
      b.bookingId,
      b.bookingDate,
      b.customerName,
      b.mobile,
      b.serviceName,
      String(b.adults + b.children),
      formatINR(b.totalAmount),
      b.paymentStatus,
      b.bookingStatus,
    ]),
    headStyles: { fillColor: [11, 79, 108], textColor: 255 },
    styles: { fontSize: 8.5, cellPadding: 3 },
  });

  doc.save(
    `riddhi_siddhi_${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${new Date()
      .toISOString()
      .slice(0, 10)}.pdf`
  );
}
