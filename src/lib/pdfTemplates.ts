import type { jsPDF } from 'jspdf';
import type {
  BookingLookupRecord,
  BookingRecord,
  ParticipantRecord,
  PdfTemplateType,
  ServiceItem,
  WebsiteSettings,
} from '../types/models';
import { formatINR } from './utils';

export interface PdfTemplateOption {
  id: PdfTemplateType;
  label: string;
  shortLabel: string;
  description: string;
}

export const PDF_TEMPLATE_OPTIONS: PdfTemplateOption[] = [
  {
    id: 'booking_request',
    label: 'Booking Request Receipt',
    shortLabel: 'Booking Slip',
    description: 'Complete booking request summary & current verification status.',
  },
  {
    id: 'payment_receipt',
    label: 'Payment Receipt',
    shortLabel: 'Payment Receipt',
    description: 'Amount summary, UPI desk reference & payment verification status.',
  },
  {
    id: 'confirmed_voucher',
    label: 'Confirmed Booking Voucher',
    shortLabel: 'Booking Voucher',
    description: 'Reporting pass with participant list, safety notes & check-in details.',
  },
  {
    id: 'travel_itinerary',
    label: 'Travel Itinerary',
    shortLabel: 'Itinerary',
    description: 'Schedule, inclusions, exclusions, instructions & Rishikesh contacts.',
  },
  {
    id: 'customer_invoice',
    label: 'Customer Invoice',
    shortLabel: 'Invoice',
    description: 'Itemized bill breakdown, discounts, payable total & owner sign-off.',
  },
];

// Brand Palette — Royal Navy Blue, Golden Yellow, White, Light Sky Blue
const NAVY: [number, number, number] = [11, 37, 69];
const NAVY_MID: [number, number, number] = [19, 64, 116];
const GOLD: [number, number, number] = [217, 155, 22];
const GOLD_LIGHT: [number, number, number] = [254, 249, 231];
const SKY_LIGHT: [number, number, number] = [239, 246, 255];
const SKY_BORDER: [number, number, number] = [191, 219, 254];
const INK: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [71, 85, 105];
const EMERALD_BG: [number, number, number] = [209, 250, 229];
const EMERALD_TXT: [number, number, number] = [6, 95, 70];
const AMBER_BG: [number, number, number] = [254, 243, 199];
const AMBER_TXT: [number, number, number] = [146, 64, 14];
const ROSE_BG: [number, number, number] = [255, 228, 230];
const ROSE_TXT: [number, number, number] = [159, 18, 57];

function formatPdfMoney(amount: number): string {
  return `Rs. ${Math.max(0, Math.round(amount)).toLocaleString('en-IN')}`;
}

function getLastTableY(doc: jsPDF, fallback: number): number {
  const autoDoc = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return autoDoc.lastAutoTable?.finalY ?? fallback;
}

function ensurePageSpace(doc: jsPDF, currentY: number, neededHeight: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededHeight > pageHeight - 24) {
    doc.addPage();
    return 20;
  }
  return currentY;
}

function drawBadge(
  doc: jsPDF,
  x: number,
  y: number,
  label: string,
  bg: [number, number, number],
  fg: [number, number, number]
): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const textWidth = doc.getTextWidth(label);
  const pillW = textWidth + 9;
  doc.setFillColor(...bg);
  doc.roundedRect(x, y, pillW, 7, 1.5, 1.5, 'F');
  doc.setTextColor(...fg);
  doc.text(label, x + 4.5, y + 4.8);
  return pillW;
}

function getTemplateMeta(
  template: PdfTemplateType,
  booking: BookingRecord | BookingLookupRecord
): { docTitle: string; subtitle: string; fileSuffix: string } {
  const isVerified = booking.paymentStatus === 'Payment Verified';
  const isConfirmed =
    booking.bookingStatus === 'Booking Confirmed' ||
    booking.bookingStatus === 'Service Scheduled' ||
    booking.bookingStatus === 'Service Completed';

  switch (template) {
    case 'payment_receipt':
      return {
        docTitle: isVerified ? 'OFFICIAL PAYMENT RECEIPT' : 'PAYMENT SUBMISSION RECEIPT (PENDING VERIFICATION)',
        subtitle: isVerified
          ? 'Payment verified and recorded by Riddhi Siddhi Yatra Club.'
          : 'Customer payment confirmation received — pending manual UPI/bank verification by admin.',
        fileSuffix: 'payment_receipt',
      };
    case 'confirmed_voucher':
      return {
        docTitle: isConfirmed ? 'CONFIRMED BOOKING VOUCHER' : 'PROVISIONAL BOOKING VOUCHER (PENDING APPROVAL)',
        subtitle: isConfirmed
          ? 'Present this voucher along with valid ID proof at reporting point.'
          : 'Provisional travel pass — final confirmation subject to admin approval.',
        fileSuffix: 'booking_voucher',
      };
    case 'travel_itinerary':
      return {
        docTitle: 'TRAVEL ITINERARY & SERVICE BRIEF',
        subtitle: 'Complete schedule, inclusions, reporting instructions & Rishikesh helpline.',
        fileSuffix: 'travel_itinerary',
      };
    case 'customer_invoice':
      return {
        docTitle: 'CUSTOMER TAX / SERVICE INVOICE',
        subtitle: 'Itemized statement of charges, discounts & payable balance.',
        fileSuffix: 'invoice',
      };
    case 'booking_request':
    default:
      return {
        docTitle: 'BOOKING REQUEST RECEIPT',
        subtitle: 'Official booking submission summary from Riddhi Siddhi Yatra Club.',
        fileSuffix: 'booking_request',
      };
  }
}

export interface GeneratePdfParams {
  template: PdfTemplateType;
  booking: BookingRecord | BookingLookupRecord;
  settings: WebsiteSettings;
  service?: ServiceItem | null;
  participants?: ParticipantRecord[];
  mode?: 'download' | 'print';
}

export async function generateBrandPdf({
  template,
  booking,
  settings,
  service,
  participants,
  mode = 'download',
}: GeneratePdfParams): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageW - marginX * 2;

  const ownerName = settings.ownerName?.trim() || 'PREM SAGAR KUSHWAHA';
  const customerName = 'customerName' in booking ? booking.customerName : booking.customerDisplayName;
  const mobile = 'mobile' in booking ? booking.mobile : 'Registered mobile on file';
  const email = 'email' in booking && booking.email ? booking.email : '—';
  const guests = 'guestCount' in booking ? booking.guestCount : booking.adults + booking.children;
  const subtotal = 'subtotal' in booking && typeof booking.subtotal === 'number' ? booking.subtotal : booking.totalAmount;
  const additionalCharges =
    'additionalCharges' in booking && typeof booking.additionalCharges === 'number'
      ? booking.additionalCharges
      : 0;
  const discountAmount =
    'discountAmount' in booking && typeof booking.discountAmount === 'number'
      ? booking.discountAmount
      : 0;

  const isPaymentVerified = booking.paymentStatus === 'Payment Verified';
  const isPaymentRejected = booking.paymentStatus === 'Payment Rejected';
  const isBookingConfirmed =
    booking.bookingStatus === 'Booking Confirmed' ||
    booking.bookingStatus === 'Service Scheduled' ||
    booking.bookingStatus === 'Service Completed';
  const isBookingRejected =
    booking.bookingStatus === 'Booking Rejected' || booking.bookingStatus === 'Booking Cancelled';

  const meta = getTemplateMeta(template, booking);

  // =========================================================================
  // 1. ROYAL NAVY HEADER BAND + GOLDEN ACCENT BAR + BRAND EMBLEM
  // =========================================================================
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 42, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 42, pageW, 2.2, 'F');

  // Vector emblem (or admin logo if dataUrl)
  let logoDrawn = false;
  if (settings.logoUrl && settings.logoUrl.startsWith('data:image/')) {
    try {
      const fmt = settings.logoUrl.includes('image/png') ? 'PNG' : 'JPEG';
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(marginX, 7, 16, 16, 2.5, 2.5, 'F');
      doc.addImage(settings.logoUrl, fmt, marginX + 1, 8, 14, 14);
      logoDrawn = true;
    } catch {
      logoDrawn = false;
    }
  }
  if (!logoDrawn) {
    doc.setFillColor(...GOLD);
    doc.roundedRect(marginX, 7.5, 15, 15, 3, 3, 'F');
    doc.setTextColor(...NAVY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('RS', marginX + 7.5, 16.5, { align: 'center' });
  }

  // Brand Title & Contact Details
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(settings.businessName.toUpperCase(), marginX + 19, 13.5);

  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`OWNER: ${ownerName.toUpperCase()}`, marginX + 19, 19);

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(settings.address, marginX + 19, 25, { maxWidth: 112 });
  doc.text(
    `WhatsApp: +91 ${settings.whatsappNumber}  |  Call: +91 ${settings.callNumber}  |  ${settings.email}`,
    marginX,
    37
  );

  // Prominent Booking ID Card (top right)
  doc.setFillColor(...NAVY_MID);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.roundedRect(pageW - marginX - 54, 7, 54, 22, 2.5, 2.5, 'FD');
  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('BOOKING ID', pageW - marginX - 27, 13, { align: 'center' });
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10.5);
  doc.text(booking.bookingId, pageW - marginX - 27, 20, { align: 'center' });
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`Issued: ${new Date().toLocaleDateString('en-IN')}`, pageW - marginX - 27, 25.5, {
    align: 'center',
  });

  // =========================================================================
  // 2. DOCUMENT TITLE & COLOUR-CODED STATUS BADGES
  // =========================================================================
  let y = 52;
  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(meta.docTitle, marginX, y);

  y += 5;
  doc.setTextColor(...MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(meta.subtitle, marginX, y);

  y += 5;
  // STRICT RULE: Never print "Payment Successful" unless Payment Verified
  const payBadgeLabel = isPaymentVerified
    ? 'PAYMENT: VERIFIED'
    : isPaymentRejected
    ? 'PAYMENT: REJECTED'
    : 'PAYMENT: VERIFICATION PENDING';
  const payBg = isPaymentVerified ? EMERALD_BG : isPaymentRejected ? ROSE_BG : AMBER_BG;
  const payFg = isPaymentVerified ? EMERALD_TXT : isPaymentRejected ? ROSE_TXT : AMBER_TXT;

  const bookBadgeLabel = `STATUS: ${booking.bookingStatus.toUpperCase()}`;
  const bookBg = isBookingConfirmed ? EMERALD_BG : isBookingRejected ? ROSE_BG : SKY_LIGHT;
  const bookFg = isBookingConfirmed ? EMERALD_TXT : isBookingRejected ? ROSE_TXT : NAVY;

  const w1 = drawBadge(doc, marginX, y, payBadgeLabel, payBg, payFg);
  drawBadge(doc, marginX + w1 + 3, y, bookBadgeLabel, bookBg, bookFg);

  y += 12;

  // =========================================================================
  // 3. CUSTOMER & SERVICE SUMMARY BLOCK (2-COLUMN SKY BLUE CARD)
  // =========================================================================
  const summaryRows: [string, string][] = [
    ['Customer Name', customerName],
    ['Contact Number', mobile],
    ['Email', email],
    ['Selected Service', booking.serviceName],
    ['Selected Package', booking.packageName || 'Standard Package'],
    [
      'Travel / Service Date',
      booking.endDate ? `${booking.bookingDate} to ${booking.endDate}` : booking.bookingDate,
    ],
    ['Travellers / Quantity', String(guests)],
  ];

  if ('preferredTime' in booking && booking.preferredTime) {
    summaryRows.push(['Preferred Time Slot', booking.preferredTime]);
  }
  if ('pickupLocation' in booking && booking.pickupLocation) {
    summaryRows.push(['Pickup / Reporting Point', booking.pickupLocation]);
  }
  if ('travelFrom' in booking && (booking.travelFrom || booking.travelTo)) {
    summaryRows.push([
      'Travel Route',
      `${booking.travelFrom || '—'} to ${booking.travelTo || '—'}${
        booking.travelClass ? ` (${booking.travelClass})` : ''
      }`,
    ]);
  }
  if ('scootyModel' in booking && booking.scootyModel) {
    summaryRows.push(['Preferred Scooty Model', booking.scootyModel]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [['Booking & Customer Details', 'Confirmed Information']],
    body: summaryRows,
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9.5,
      cellPadding: 3.5,
    },
    bodyStyles: {
      textColor: INK,
      fontSize: 9,
      cellPadding: 3,
    },
    alternateRowStyles: {
      fillColor: SKY_LIGHT,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 58, textColor: NAVY },
    },
    styles: {
      lineColor: SKY_BORDER,
      lineWidth: 0.2,
    },
  });

  y = getLastTableY(doc, y + 60) + 7;

  // =========================================================================
  // 4. PRICE BREAKDOWN & HIGHLIGHTED TOTAL BOX
  // =========================================================================
  if (template !== 'travel_itinerary') {
    y = ensurePageSpace(doc, y, 52);

    const balanceDue = Math.max(0, booking.totalAmount - (isPaymentVerified ? booking.payableNowAmount : 0));
    const billingRows: [string, string][] = [
      ['Base Package / Service Subtotal', booking.totalAmount > 0 ? formatPdfMoney(subtotal) : 'Quote on confirmation'],
    ];
    if (additionalCharges > 0) {
      billingRows.push(['Additional Charges / Permits', formatPdfMoney(additionalCharges)]);
    }
    if (discountAmount > 0) {
      billingRows.push([
        'Promotional Discount' + ('offerCode' in booking && booking.offerCode ? ` (${booking.offerCode})` : ''),
        `- ${formatPdfMoney(discountAmount)}`,
      ]);
    }
    billingRows.push([
      'Total Booking Amount',
      booking.totalAmount > 0 ? formatPdfMoney(booking.totalAmount) : 'To be confirmed by desk',
    ]);
    billingRows.push([
      isPaymentVerified ? 'Verified Paid Amount' : 'Payable / Claimed Amount (Unverified)',
      booking.payableNowAmount > 0 ? formatPdfMoney(booking.payableNowAmount) : 'Pending desk quote',
    ]);
    if (template === 'customer_invoice' || template === 'payment_receipt') {
      billingRows.push([
        'Remaining Balance Due',
        booking.totalAmount > 0 ? formatPdfMoney(balanceDue) : 'As per final confirmation',
      ]);
    }

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['Billing & Payment Breakdown', 'Amount (INR)']],
      body: billingRows,
      theme: 'grid',
      headStyles: {
        fillColor: NAVY_MID,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9.5,
        cellPadding: 3.5,
      },
      bodyStyles: {
        textColor: INK,
        fontSize: 9,
        cellPadding: 3,
      },
      alternateRowStyles: {
        fillColor: SKY_LIGHT,
      },
      columnStyles: {
        0: { fontStyle: 'bold', textColor: NAVY },
        1: { halign: 'right', fontStyle: 'bold', cellWidth: 55 },
      },
      styles: {
        lineColor: SKY_BORDER,
        lineWidth: 0.2,
      },
    });

    y = getLastTableY(doc, y + 40) + 5;

    // Highlighted Golden Total Payable Strip
    y = ensurePageSpace(doc, y, 22);
    doc.setFillColor(...GOLD_LIGHT);
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX, y, contentW, 15, 2.5, 2.5, 'FD');

    doc.setTextColor(...NAVY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      isPaymentVerified
        ? 'PAYMENT VERIFIED BY ADMIN DESK'
        : 'MANUAL PAYMENT VERIFICATION NOTICE',
      marginX + 4,
      y + 5.8
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...MUTED);
    doc.text(
      isPaymentVerified
        ? `Received & verified by Riddhi Siddhi Yatra Club (${formatINR(booking.payableNowAmount)}).`
        : 'Customer clicked "I HAVE PAID". Payment is NOT confirmed until verified manually by our desk.',
      marginX + 4,
      y + 11.2,
      { maxWidth: contentW - 56 }
    );

    doc.setTextColor(...NAVY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(
      booking.payableNowAmount > 0 ? formatPdfMoney(booking.payableNowAmount) : 'Pending Quote',
      pageW - marginX - 4,
      y + 9.5,
      { align: 'right' }
    );
    y += 20;
  }

  // =========================================================================
  // 5. PARTICIPANT TABLE (AUTO-PAGINATED IF AVAILABLE)
  // =========================================================================
  if (participants && participants.length > 0) {
    y = ensurePageSpace(doc, y, 36);
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['#', 'Participant Full Name', 'Age', 'Gender', 'Mobile', 'ID Type']],
      body: participants.map((p, idx) => [
        String(idx + 1),
        p.fullName,
        String(p.age),
        p.gender || '—',
        p.mobile || '—',
        p.idType || '—',
      ]),
      theme: 'grid',
      headStyles: {
        fillColor: NAVY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.8,
      },
      bodyStyles: {
        fontSize: 8.5,
        textColor: INK,
      },
      alternateRowStyles: {
        fillColor: SKY_LIGHT,
      },
      styles: {
        lineColor: SKY_BORDER,
        lineWidth: 0.2,
      },
    });
    y = getLastTableY(doc, y + 28) + 7;
  }

  // =========================================================================
  // 6. ITINERARY, INCLUSIONS, EXCLUSIONS & SAFETY INSTRUCTIONS
  // =========================================================================
  if (service && (template === 'travel_itinerary' || template === 'confirmed_voucher')) {
    const infoBlocks: [string, string][] = [];
    if (service.duration) infoBlocks.push(['Duration', service.duration]);
    if (service.itinerary) infoBlocks.push(['Itinerary & Schedule', service.itinerary]);
    if (service.inclusions?.length) infoBlocks.push(['Inclusions', service.inclusions.join(' • ')]);
    if (service.exclusions?.length) infoBlocks.push(['Exclusions', service.exclusions.join(' • ')]);
    if (service.instructions) infoBlocks.push(['Important Instructions', service.instructions]);
    if (service.safetyRequirements) infoBlocks.push(['Safety & Age Rules', service.safetyRequirements]);

    if (infoBlocks.length > 0) {
      y = ensurePageSpace(doc, y, 42);
      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX },
        head: [['Service Guide & Reporting Instructions', 'Details']],
        body: infoBlocks,
        theme: 'grid',
        headStyles: {
          fillColor: NAVY,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 9.2,
        },
        bodyStyles: {
          fontSize: 8.5,
          textColor: INK,
          cellPadding: 3,
        },
        alternateRowStyles: {
          fillColor: SKY_LIGHT,
        },
        columnStyles: {
          0: { fontStyle: 'bold', cellWidth: 52, textColor: NAVY },
        },
        styles: {
          lineColor: SKY_BORDER,
          lineWidth: 0.2,
        },
      });
      y = getLastTableY(doc, y + 40) + 7;
    }
  }

  // Ticket disclaimer if applicable
  if (booking.isTicketRequest) {
    y = ensurePageSpace(doc, y, 20);
    doc.setFillColor(...AMBER_BG);
    doc.roundedRect(marginX, y, contentW, 13, 2, 2, 'F');
    doc.setTextColor(...AMBER_TXT);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text(
      'TICKET REQUEST NOTICE: Train, Flight & Bus ticket confirmation is subject to actual seat availability and official operator booking confirmation.',
      marginX + 3.5,
      y + 5.2,
      { maxWidth: contentW - 7 }
    );
    y += 17;
  }

  // =========================================================================
  // 7. CANCELLATION POLICY & OWNER SIGNATORY BLOCK
  // =========================================================================
  y = ensurePageSpace(doc, y, 40);
  doc.setFillColor(...SKY_LIGHT);
  doc.setDrawColor(...SKY_BORDER);
  doc.roundedRect(marginX, y, contentW, 20, 2, 2, 'FD');

  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('CANCELLATION & REFUND POLICY', marginX + 3.5, y + 5.5);

  doc.setTextColor(...MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const policyText =
    settings.refundPolicy?.trim() ||
    'Cancellations, rescheduling, and weather-related adjustments are coordinated directly by our Rishikesh desk. Please carry valid original government ID proof during check-in.';
  doc.text(policyText, marginX + 3.5, y + 10.5, { maxWidth: contentW - 7 });

  y += 26;
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.35);
  doc.line(pageW - marginX - 62, y + 8, pageW - marginX, y + 8);
  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(ownerName.toUpperCase(), pageW - marginX, y + 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(`Owner & Authorized Signatory • ${settings.businessName}`, pageW - marginX, y + 17.5, {
    align: 'right',
  });

  // Left-side help desk info
  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('RISHIKESH SUPPORT DESK', marginX, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(`WhatsApp: +91 ${settings.whatsappNumber}  |  Call: +91 ${settings.callNumber}`, marginX, y + 13);
  doc.text(`Email: ${settings.email}`, marginX, y + 17.5);

  // =========================================================================
  // 8. MULTI-PAGE FOOTER WITH "Page X of Y" ON EVERY PAGE
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFillColor(...NAVY);
    doc.rect(0, pageH - 12, pageW, 12, 'F');
    doc.setFillColor(...GOLD);
    doc.rect(0, pageH - 12.6, pageW, 0.8, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `${settings.businessName} • Owner: ${ownerName} • Laxman Jhula, Rishikesh`,
      marginX,
      pageH - 5
    );
    doc.setTextColor(245, 183, 0);
    doc.setFont('helvetica', 'bold');
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 5, { align: 'right' });
  }

  const fileName = `${booking.bookingId}_${meta.fileSuffix}.pdf`;

  if (mode === 'print') {
    // Safe iframe print without blocked window.open popups
    const blobUrl = doc.output('bloburl');
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = String(blobUrl);
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        doc.save(fileName);
      }
      window.setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(String(blobUrl));
      }, 60000);
    };
    return;
  }

  doc.save(fileName);
}
