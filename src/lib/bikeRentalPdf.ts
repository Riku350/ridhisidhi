import type {
  RentalBookingLookupRecord,
  RentalBookingRecord,
  RentalVehicle,
  WebsiteSettings,
} from '../types/models';
import { DEFAULT_DEPOSIT_REFUND_POLICY, DEFAULT_RENTAL_TERMS } from './defaults';
import { formatDateReadable, formatTime12Hour, VEHICLE_CATEGORY_LABELS } from './bikeRentalService';

export type BikeRentalPdfKind = 'rental_agreement' | 'rental_invoice' | 'rental_request_receipt';

const NAVY: [number, number, number] = [11, 37, 69];
const ROYAL: [number, number, number] = [19, 64, 116];
const GOLD: [number, number, number] = [217, 155, 22];
const GOLD_LIGHT: [number, number, number] = [254, 248, 224];
const SKY: [number, number, number] = [239, 246, 255];
const SLATE_DARK: [number, number, number] = [22, 34, 52];
const SLATE_MUTED: [number, number, number] = [92, 108, 128];
const BORDER: [number, number, number] = [210, 222, 236];
const EMERALD: [number, number, number] = [15, 118, 110];
const AMBER: [number, number, number] = [180, 83, 9];
const ROSE: [number, number, number] = [190, 18, 60];

function inr(n: number): string {
  return `Rs. ${Math.round(Math.max(0, n)).toLocaleString('en-IN')}`;
}

export interface BikeRentalPdfInput {
  kind: BikeRentalPdfKind;
  booking: RentalBookingRecord | RentalBookingLookupRecord;
  vehicle?: RentalVehicle | null;
  registrationNumber?: string; // Admin-only optional field for internal signed agreement
  settings: WebsiteSettings;
  mode?: 'download' | 'print';
}

function isFullRecord(
  b: RentalBookingRecord | RentalBookingLookupRecord
): b is RentalBookingRecord {
  return 'customerName' in b;
}

export async function generateBikeRentalPdf(input: BikeRentalPdfInput): Promise<void> {
  const { kind, booking, vehicle, registrationNumber, settings, mode = 'download' } = input;
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentW = pageW - margin * 2;
  const ownerName = settings.ownerName?.trim() || 'PREM SAGAR KUSHWAHA';
  const businessName = settings.businessName || 'RIDDHI SIDDHI YATRA CLUB';

  const titles: Record<BikeRentalPdfKind, { label: string; badge: string }> = {
    rental_agreement: {
      label: 'TWO-WHEELER RENTAL AGREEMENT',
      badge: 'OFFICIAL RENTAL CONTRACT',
    },
    rental_invoice: {
      label: 'BIKE RENTAL INVOICE & DEPOSIT STATEMENT',
      badge: 'RENTAL & DEPOSIT BILL',
    },
    rental_request_receipt: {
      label: 'BIKE RENTAL BOOKING REQUEST RECEIPT',
      badge: 'REQUEST ACKNOWLEDGEMENT',
    },
  };

  let y = 0;

  const drawPageHeader = () => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, pageW, 96, 'F');
    doc.setFillColor(...GOLD);
    doc.rect(0, 96, pageW, 5, 'F');

    // Monogram emblem
    doc.setFillColor(...GOLD);
    doc.roundedRect(margin, 20, 46, 46, 8, 8, 'F');
    doc.setTextColor(...NAVY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('RS', margin + 23, 49, { align: 'center' });

    // Business title & tagline
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(businessName.toUpperCase(), margin + 58, 36);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(245, 199, 70);
    doc.text(`BIKE & SCOOTY RENTAL DIVISION  |  OWNER: ${ownerName.toUpperCase()}`, margin + 58, 52);

    doc.setTextColor(215, 228, 245);
    doc.setFontSize(8);
    doc.text(
      `Laxman Jhula, Rishikesh  |  WhatsApp: +91 ${settings.whatsappNumber}  |  Call: +91 ${settings.callNumber}`,
      margin + 58,
      67
    );
    doc.text(settings.email, margin + 58, 79);

    // Right badge
    doc.setFillColor(...ROYAL);
    doc.roundedRect(pageW - margin - 155, 22, 155, 48, 6, 6, 'F');
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(0.8);
    doc.roundedRect(pageW - margin - 155, 22, 155, 48, 6, 6, 'S');
    doc.setTextColor(245, 199, 70);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(titles[kind].badge, pageW - margin - 77.5, 38, { align: 'center' });
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    doc.text(booking.bookingId, pageW - margin - 77.5, 56, { align: 'center' });

    y = 122;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 64) {
      doc.addPage();
      drawPageHeader();
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(34);
    doc.setFillColor(...SKY);
    doc.roundedRect(margin, y, contentW, 24, 5, 5, 'F');
    doc.setFillColor(...NAVY);
    doc.rect(margin, y, 4, 24, 'F');
    doc.setTextColor(...NAVY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(title.toUpperCase(), margin + 12, y + 15.5);
    y += 32;
  };

  const drawKeyValueGrid = (rows: [string, string][]) => {
    const colW = contentW / 2 - 8;
    for (let i = 0; i < rows.length; i += 2) {
      ensureSpace(36);
      const left = rows[i];
      const right = rows[i + 1];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(left[0].toUpperCase(), margin + 4, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...SLATE_DARK);
      const leftLines = doc.splitTextToSize(left[1] || '-', colW - 6);
      doc.text(leftLines, margin + 4, y + 12);

      let rightHeight = 12;
      if (right) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...SLATE_MUTED);
        doc.text(right[0].toUpperCase(), margin + colW + 18, y);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_DARK);
        const rightLines = doc.splitTextToSize(right[1] || '-', colW - 6);
        doc.text(rightLines, margin + colW + 18, y + 12);
        rightHeight = rightLines.length * 12;
      }

      const rowH = Math.max(leftLines.length * 12, rightHeight) + 14;
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.5);
      doc.line(margin, y + rowH - 5, pageW - margin, y + rowH - 5);
      y += rowH;
    }
    y += 6;
  };

  drawPageHeader();

  // Document Main Banner
  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(titles[kind].label, margin, y);

  const isVerifiedPayment = booking.paymentStatus === 'Payment Verified';
  const statusColor =
    booking.bookingStatus === 'Booking Confirmed' ||
    booking.bookingStatus === 'Booking Completed' ||
    booking.bookingStatus === 'Vehicle Handed Over'
      ? EMERALD
      : booking.bookingStatus === 'Booking Rejected' || booking.bookingStatus === 'Booking Cancelled'
        ? ROSE
        : AMBER;

  doc.setFillColor(statusColor[0], statusColor[1], statusColor[2]);
  doc.roundedRect(pageW - margin - 170, y - 13, 170, 20, 4, 4, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(booking.bookingStatus.toUpperCase(), pageW - margin - 85, y, { align: 'center' });

  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_MUTED);
  const paymentDisplay = isVerifiedPayment
    ? 'Payment Status: VERIFIED BY ADMIN'
    : `Payment Status: ${booking.paymentStatus.toUpperCase()} (Not Yet Verified)`;
  doc.text(
    `${paymentDisplay}   |   Security Deposit Status: ${booking.depositStatus.toUpperCase()}`,
    margin,
    y
  );
  y += 18;

  // Section 1: Customer Details
  const customerName = isFullRecord(booking) ? booking.customerName : booking.customerDisplayName;
  drawSectionHeading('1. Customer & Rider Information');
  const customerRows: [string, string][] = [
    ['Customer Name', customerName],
    ['Booking Reference ID', booking.bookingId],
  ];
  if (isFullRecord(booking)) {
    customerRows.push(
      ['Mobile Number', `+91 ${booking.mobile}`],
      ['WhatsApp Number', `+91 ${booking.whatsapp}`],
      ['Rider Age', `${booking.riderAge} Years`],
      ['Email Address', booking.email || 'Not Provided'],
      ['Current / Stay Address', booking.currentAddress],
      [
        'Driving Licence & Docs',
        `${booking.drivingLicenceNumber ? `DL: ${booking.drivingLicenceNumber} | ` : ''}${booking.documentStatus}`,
      ]
    );
  }
  drawKeyValueGrid(customerRows);

  // Section 2: Vehicle & Rental Schedule
  drawSectionHeading('2. Vehicle & Rental Schedule');
  const durationLabel =
    booking.durationDays > 0
      ? `${booking.durationDays} Day${booking.durationDays > 1 ? 's' : ''} (${booking.durationHours} hrs)`
      : `${booking.durationHours} Hour${booking.durationHours > 1 ? 's' : ''}`;

  const vehicleRows: [string, string][] = [
    ['Selected Vehicle', booking.vehicleName],
    ['Vehicle Category', VEHICLE_CATEGORY_LABELS[booking.vehicleCategory] || booking.vehicleCategory],
    [
      'Pickup Date & Time',
      `${formatDateReadable(booking.startDate)} at ${formatTime12Hour(booking.startTime)}`,
    ],
    [
      'Return Date & Time',
      `${formatDateReadable(booking.returnDate)} at ${formatTime12Hour(booking.returnTime)}`,
    ],
    ['Pickup Location', booking.pickupLocation],
    ['Return Location', booking.returnLocation],
    ['Rental Duration', durationLabel],
    ['Helmet & Fuel Policy', vehicle ? `${vehicle.helmetAvailability} | ${vehicle.fuelPolicy}` : '2 ISI Helmets | Same-to-Same Fuel'],
  ];
  if (registrationNumber) {
    vehicleRows.push(['Vehicle Registration (Office Record)', registrationNumber]);
  }
  drawKeyValueGrid(vehicleRows);

  // Section 3: Rental Price & Refundable Security Deposit Breakdown (Strictly Separated)
  drawSectionHeading('3. Rental Tariff & Refundable Security Deposit Breakdown');
  ensureSpace(145);

  const tableRows: [string, string, boolean?][] = [
    ['Rental Charges (Vehicle Usage Income)', inr(booking.rentalCharges)],
  ];
  if (booking.additionalCharges > 0) {
    tableRows.push(['Additional Charges', inr(booking.additionalCharges)]);
  }
  if (booking.discountAmount > 0) {
    tableRows.push(['Promotional Discount', `- ${inr(booking.discountAmount)}`]);
  }
  tableRows.push(
    ['Refundable Security Deposit (Held Separately)', inr(booking.securityDeposit)],
    ['TOTAL AMOUNT REQUIRED (Rental + Deposit)', inr(booking.totalRequired), true],
    ['Advance Booking Payment', inr(booking.advancePayment)],
    ['Remaining Payable at Pickup (Incl. Deposit)', inr(booking.remainingAmount), true]
  );

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.7);
  doc.roundedRect(margin, y, contentW, tableRows.length * 24 + 6, 6, 6, 'S');
  let ty = y + 18;
  tableRows.forEach(([label, val, bold], idx) => {
    if (bold) {
      doc.setFillColor(...(idx === tableRows.length - 1 ? GOLD_LIGHT : SKY));
      doc.rect(margin + 1, ty - 13, contentW - 2, 22, 'F');
    }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 9.6 : 9);
    doc.setTextColor(...(bold ? NAVY : SLATE_DARK));
    doc.text(label, margin + 12, ty);
    doc.text(val, pageW - margin - 12, ty, { align: 'right' });
    if (idx < tableRows.length - 1) {
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.4);
      doc.line(margin + 8, ty + 6, pageW - margin - 8, ty + 6);
    }
    ty += 24;
  });
  y = ty + 8;

  // Deposit Refund Note Box
  ensureSpace(58);
  const depositPolicy = vehicle?.depositRefundPolicy || DEFAULT_DEPOSIT_REFUND_POLICY;
  const depositLines = doc.splitTextToSize(depositPolicy, contentW - 24);
  const depBoxH = depositLines.length * 11 + 26;
  doc.setFillColor(...GOLD_LIGHT);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.8);
  doc.roundedRect(margin, y, contentW, depBoxH, 6, 6, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text('SECURITY DEPOSIT REFUND POLICY (SEPARATE FROM RENTAL INCOME)', margin + 12, y + 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_DARK);
  doc.text(depositLines, margin + 12, y + 28);
  y += depBoxH + 14;

  // Terms & Conditions (Detailed for Agreement, Compact for Receipt/Invoice)
  drawSectionHeading(
    kind === 'rental_agreement'
      ? '4. Vehicle Rental Terms, Safety & Liability Conditions'
      : '4. Important Rental Terms & Verification Policy'
  );
  const rawTerms = vehicle?.rentalTerms || DEFAULT_RENTAL_TERMS;
  const termLines = doc.splitTextToSize(rawTerms, contentW - 12);
  for (const line of termLines) {
    ensureSpace(14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(...SLATE_DARK);
    doc.text(line, margin + 6, y);
    y += 12;
  }
  y += 14;

  // Customer & Owner Signature Blocks
  ensureSpace(92);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.7);
  doc.roundedRect(margin, y, contentW, 78, 6, 6, 'S');

  // Left: Customer / Rider Signature
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text('CUSTOMER / RIDER DECLARATION & SIGNATURE', margin + 14, y + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('I confirm my Driving Licence is valid and agree to all rental terms.', margin + 14, y + 29);
  doc.setDrawColor(...NAVY);
  doc.line(margin + 14, y + 54, margin + contentW / 2 - 24, y + 54);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text(customerName, margin + 14, y + 67);

  // Right: Owner / Authorized Signatory
  const rightX = margin + contentW / 2 + 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text(`FOR ${businessName.toUpperCase()}`, rightX, y + 16);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(12);
  doc.setTextColor(...ROYAL);
  doc.text(ownerName, rightX, y + 46);
  doc.setDrawColor(...NAVY);
  doc.line(rightX, y + 54, pageW - margin - 14, y + 54);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_DARK);
  doc.text(`Owner: ${ownerName} (Authorized Signatory)`, rightX, y + 67);

  // Footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.6);
    doc.line(margin, pageH - 36, pageW - margin, pageH - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(
      `${businessName} • Anand Dham Ashram, Near Paidal Marg, Laxman Jhula, Rishikesh`,
      margin,
      pageH - 22
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 22, { align: 'right' });
  }

  const safeId = booking.bookingId.replace(/[^A-Z0-9\-]/gi, '');
  const filename = `${safeId}_${kind}.pdf`;

  if (mode === 'print') {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          document.body.removeChild(iframe);
          URL.revokeObjectURL(url);
        }, 60_000);
      }
    };
    return;
  }

  doc.save(filename);
}
