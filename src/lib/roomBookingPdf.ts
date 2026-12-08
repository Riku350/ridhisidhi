import type {
  RoomBookingLookupRecord,
  RoomBookingRecord,
  WebsiteSettings,
} from '../types/models';
import { DEFAULT_ROOM_RULES } from './defaults';
import { ROOM_CATEGORY_LABELS } from './roomService';
import { formatINR } from './utils';

export interface RoomPdfData {
  bookingId: string;
  customerName: string;
  mobile?: string;
  roomName: string;
  roomCategory: RoomBookingRecord['roomCategory'];
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guests: number;
  roomsBooked: number;
  specialRequest?: string;
  roomCharges: number;
  additionalCharges: number;
  discountAmount: number;
  totalAmount: number;
  advancePayment: number;
  remainingAmount: number;
  payableNowAmount: number;
  paymentStatus: string;
  bookingStatus: string;
  rejectionReason?: string;
  roomRules?: string;
  checkInTime?: string;
  checkOutTime?: string;
  location?: string;
}

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fromRoomBookingRecord(
  record: RoomBookingRecord,
  extra?: { roomRules?: string; checkInTime?: string; checkOutTime?: string; location?: string },
): RoomPdfData {
  return {
    bookingId: record.bookingId,
    customerName: record.customerName,
    mobile: record.mobile,
    roomName: record.roomName,
    roomCategory: record.roomCategory,
    checkInDate: record.checkInDate,
    checkOutDate: record.checkOutDate,
    nights: record.nights,
    guests: record.guests,
    roomsBooked: record.roomsBooked,
    specialRequest: record.specialRequest,
    roomCharges: record.roomCharges,
    additionalCharges: record.additionalCharges,
    discountAmount: record.discountAmount,
    totalAmount: record.totalAmount,
    advancePayment: record.advancePayment,
    remainingAmount: record.remainingAmount,
    payableNowAmount: record.payableNowAmount,
    paymentStatus: record.paymentStatus,
    bookingStatus: record.bookingStatus,
    rejectionReason: record.rejectionReason,
    roomRules: extra?.roomRules,
    checkInTime: extra?.checkInTime,
    checkOutTime: extra?.checkOutTime,
    location: extra?.location,
  };
}

export function fromRoomLookupRecord(
  record: RoomBookingLookupRecord,
  extra?: { roomRules?: string; checkInTime?: string; checkOutTime?: string; location?: string },
): RoomPdfData {
  return {
    bookingId: record.bookingId,
    customerName: record.customerDisplayName,
    roomName: record.roomName,
    roomCategory: record.roomCategory,
    checkInDate: record.checkInDate,
    checkOutDate: record.checkOutDate,
    nights: record.nights,
    guests: record.guests,
    roomsBooked: record.roomsBooked,
    roomCharges: record.roomCharges,
    additionalCharges: record.additionalCharges,
    discountAmount: record.discountAmount,
    totalAmount: record.totalAmount,
    advancePayment: record.advancePayment,
    remainingAmount: record.remainingAmount,
    payableNowAmount: record.payableNowAmount,
    paymentStatus: record.paymentStatus,
    bookingStatus: record.bookingStatus,
    rejectionReason: record.rejectionReason,
    roomRules: extra?.roomRules,
    checkInTime: extra?.checkInTime,
    checkOutTime: extra?.checkOutTime,
    location: extra?.location,
  };
}

function getStatusBadgeStyle(status: string): { bg: string; color: string; border: string } {
  if (status === 'Payment Verified' || status === 'Booking Confirmed' || status === 'Checked In' || status === 'Checked Out') {
    return { bg: '#ECFDF5', color: '#065F46', border: '#6EE7B7' };
  }
  if (status.includes('Rejected') || status.includes('Cancelled')) {
    return { bg: '#FEF2F2', color: '#991B1B', border: '#FCA5A5' };
  }
  return { bg: '#FFFBEB', color: '#92400E', border: '#FCD34D' };
}

export function buildRoomBookingPdfHtml(data: RoomPdfData, settings: WebsiteSettings): string {
  const ownerName = settings.ownerName || 'PREM SAGAR KUSHWAHA';
  const payStyle = getStatusBadgeStyle(data.paymentStatus);
  const statusStyle = getStatusBadgeStyle(data.bookingStatus);
  const issuedDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const rulesLines = (data.roomRules || DEFAULT_ROOM_RULES)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const logoBlock = settings.logoUrl
    ? `<img src="${escapeHtml(settings.logoUrl)}" alt="${escapeHtml(settings.businessName)}" style="width:54px;height:54px;object-fit:contain;border-radius:12px;background:#FFFFFF;padding:4px;" />`
    : `<div style="width:54px;height:54px;border-radius:14px;background:linear-gradient(135deg,#F5B700,#D99B16);display:flex;align-items:center;justify-content:center;color:#0B2545;font-weight:900;font-size:21px;letter-spacing:-0.5px;border:2px solid #FDE68A;">RS</div>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Room Booking Voucher - ${escapeHtml(data.bookingId)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .sheet {
      max-width: 794px;
      margin: 0 auto;
      border: 2px solid #0B2545;
      border-radius: 16px;
      overflow: hidden;
      background: #FFFFFF;
    }
    .header {
      background: linear-gradient(135deg, #071B33 0%, #0B2545 60%, #133A6B 100%);
      color: #FFFFFF;
      padding: 22px 26px;
      border-bottom: 5px solid #D99B16;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
    }
    .brand-row { display: flex; align-items: center; gap: 14px; }
    .brand-title { font-size: 20px; font-weight: 900; letter-spacing: 0.4px; margin: 0; color: #FFFFFF; }
    .brand-sub { font-size: 11px; color: #F5B700; font-weight: 700; margin: 3px 0 0; text-transform: uppercase; letter-spacing: 1px; }
    .owner-tag { font-size: 11px; color: #DBEAFE; margin-top: 4px; }
    .doc-badge { text-align: right; }
    .doc-type {
      display: inline-block;
      background: #D99B16;
      color: #0B2545;
      font-size: 11px;
      font-weight: 900;
      padding: 5px 12px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.8px;
    }
    .booking-id {
      font-size: 18px;
      font-weight: 900;
      color: #FFFFFF;
      margin-top: 8px;
      letter-spacing: 0.6px;
    }
    .issued { font-size: 11px; color: #CBD5E1; margin-top: 2px; }
    .status-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 12px 26px;
      background: #F4F8FC;
      border-bottom: 1px solid #DBEAFE;
      flex-wrap: wrap;
    }
    .pill {
      display: inline-block;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      border: 1px solid;
    }
    .content { padding: 20px 26px 24px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
    .card {
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 14px 16px;
      background: #FAFCFF;
    }
    .card-title {
      font-size: 11px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #0B2545;
      border-bottom: 2px solid #F5B700;
      padding-bottom: 5px;
      margin: 0 0 10px;
    }
    .row { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: 12.5px; }
    .label { color: #64748B; font-weight: 600; }
    .val { color: #0B2545; font-weight: 800; text-align: right; }
    .stay-banner {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      background: linear-gradient(90deg, #0B2545 0%, #163C6B 100%);
      color: #FFFFFF;
      padding: 14px 16px;
      border-radius: 12px;
      margin-bottom: 16px;
    }
    .stay-cell-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.8px; color: #F5B700; font-weight: 800; }
    .stay-cell-val { font-size: 14px; font-weight: 900; margin-top: 3px; }
    .stay-cell-sub { font-size: 10px; color: #CBD5E1; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 12.5px; }
    th {
      background: #0B2545;
      color: #FFFFFF;
      text-align: left;
      padding: 9px 12px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.7px;
    }
    th:last-child, td:last-child { text-align: right; }
    td { padding: 9px 12px; border-bottom: 1px solid #E2E8F0; color: #1E293B; }
    tr.total-row td {
      background: #FFFBEB;
      border-top: 2px solid #D99B16;
      border-bottom: 2px solid #D99B16;
      font-weight: 900;
      font-size: 14px;
      color: #0B2545;
    }
    .rules-box {
      border: 1px solid #FDE68A;
      background: #FFFDF5;
      border-radius: 12px;
      padding: 13px 16px;
      margin-bottom: 16px;
    }
    .rules-box ul { margin: 6px 0 0; padding-left: 16px; font-size: 11.5px; color: #334155; line-height: 1.55; }
    .footer {
      background: #0B2545;
      color: #E2E8F0;
      padding: 14px 26px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      font-size: 11px;
    }
    .footer strong { color: #F5B700; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand-row">
        ${logoBlock}
        <div>
          <h1 class="brand-title">${escapeHtml(settings.businessName)}</h1>
          <p class="brand-sub">Official Rishikesh Room Booking Voucher</p>
          <div class="owner-tag">Owner & Host: <strong>${escapeHtml(ownerName)}</strong></div>
        </div>
      </div>
      <div class="doc-badge">
        <span class="doc-type">Room Booking</span>
        <div class="booking-id">${escapeHtml(data.bookingId)}</div>
        <div class="issued">Issued: ${escapeHtml(issuedDate)}</div>
      </div>
    </div>

    <div class="status-bar">
      <div>
        <span style="font-size:11px;font-weight:700;color:#475569;margin-right:6px;">BOOKING STATUS:</span>
        <span class="pill" style="background:${statusStyle.bg};color:${statusStyle.color};border-color:${statusStyle.border};">${escapeHtml(data.bookingStatus)}</span>
      </div>
      <div>
        <span style="font-size:11px;font-weight:700;color:#475569;margin-right:6px;">PAYMENT STATUS:</span>
        <span class="pill" style="background:${payStyle.bg};color:${payStyle.color};border-color:${payStyle.border};">${escapeHtml(data.paymentStatus)}</span>
      </div>
    </div>

    <div class="content">
      <div class="stay-banner">
        <div>
          <div class="stay-cell-label">Check-In</div>
          <div class="stay-cell-val">${escapeHtml(data.checkInDate)}</div>
          <div class="stay-cell-sub">${escapeHtml(data.checkInTime || '12:00 PM')}</div>
        </div>
        <div>
          <div class="stay-cell-label">Check-Out</div>
          <div class="stay-cell-val">${escapeHtml(data.checkOutDate)}</div>
          <div class="stay-cell-sub">${escapeHtml(data.checkOutTime || '11:00 AM')}</div>
        </div>
        <div>
          <div class="stay-cell-label">Duration</div>
          <div class="stay-cell-val">${escapeHtml(data.nights)} Night${data.nights > 1 ? 's' : ''}</div>
          <div class="stay-cell-sub">${escapeHtml(data.roomsBooked)} Room${data.roomsBooked > 1 ? 's' : ''}</div>
        </div>
        <div>
          <div class="stay-cell-label">Total Guests</div>
          <div class="stay-cell-val">${escapeHtml(data.guests)} Guest${data.guests > 1 ? 's' : ''}</div>
          <div class="stay-cell-sub">ID required at check-in</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h2 class="card-title">Guest Information</h2>
          <div class="row"><span class="label">Guest Name</span><span class="val">${escapeHtml(data.customerName)}</span></div>
          ${data.mobile ? `<div class="row"><span class="label">Mobile Number</span><span class="val">+91 ${escapeHtml(data.mobile)}</span></div>` : ''}
          <div class="row"><span class="label">Booking ID</span><span class="val">${escapeHtml(data.bookingId)}</span></div>
          ${data.specialRequest ? `<div class="row"><span class="label">Special Request</span><span class="val">${escapeHtml(data.specialRequest)}</span></div>` : ''}
        </div>
        <div class="card">
          <h2 class="card-title">Room Details</h2>
          <div class="row"><span class="label">Room Name</span><span class="val">${escapeHtml(data.roomName)}</span></div>
          <div class="row"><span class="label">Room Category</span><span class="val">${escapeHtml(ROOM_CATEGORY_LABELS[data.roomCategory] || data.roomCategory)}</span></div>
          <div class="row"><span class="label">Rooms Reserved</span><span class="val">${escapeHtml(data.roomsBooked)}</span></div>
          <div class="row"><span class="label">Location</span><span class="val">${escapeHtml(data.location || settings.address)}</span></div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Room Charge Breakdown</th>
            <th>Details</th>
            <th>Amount (INR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Room Tariff</strong></td>
            <td>${escapeHtml(data.nights)} Night${data.nights > 1 ? 's' : ''} × ${escapeHtml(data.roomsBooked)} Room${data.roomsBooked > 1 ? 's' : ''}</td>
            <td>${escapeHtml(formatINR(data.roomCharges))}</td>
          </tr>
          ${
            data.additionalCharges > 0
              ? `<tr><td>Additional Charges</td><td>Taxes / extra amenities</td><td>${escapeHtml(formatINR(data.additionalCharges))}</td></tr>`
              : ''
          }
          ${
            data.discountAmount > 0
              ? `<tr><td>Promotional Discount</td><td>Offer applied</td><td style="color:#059669;font-weight:700;">- ${escapeHtml(formatINR(data.discountAmount))}</td></tr>`
              : ''
          }
          <tr class="total-row">
            <td colspan="2">Total Stay Amount</td>
            <td>${escapeHtml(formatINR(data.totalAmount))}</td>
          </tr>
          <tr>
            <td colspan="2"><strong>Advance / Paid Online (${escapeHtml(data.paymentStatus)})</strong></td>
            <td><strong>${escapeHtml(formatINR(data.payableNowAmount))}</strong></td>
          </tr>
          <tr>
            <td colspan="2"><strong>Remaining Payable at Check-In</strong></td>
            <td><strong style="color:#B45309;">${escapeHtml(formatINR(data.remainingAmount))}</strong></td>
          </tr>
        </tbody>
      </table>

      ${
        data.rejectionReason
          ? `<div style="border:1px solid #FCA5A5;background:#FEF2F2;color:#991B1B;padding:10px 14px;border-radius:10px;font-size:12px;margin-bottom:14px;"><strong>Admin Note:</strong> ${escapeHtml(data.rejectionReason)}</div>`
          : ''
      }

      <div class="rules-box">
        <h2 class="card-title" style="margin-bottom:6px;">Important Room Rules & Check-in Guidelines</h2>
        <ul>
          ${rulesLines.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <div class="footer">
      <div>
        <strong>${escapeHtml(settings.businessName)}</strong><br/>
        ${escapeHtml(settings.address)}
      </div>
      <div style="text-align:right;">
        WhatsApp: <strong>+91 ${escapeHtml(settings.whatsappNumber)}</strong> | Call: <strong>+91 ${escapeHtml(settings.callNumber)}</strong><br/>
        Email: ${escapeHtml(settings.email)}
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function printRoomBookingPdf(data: RoomPdfData, settings: WebsiteSettings): void {
  const html = buildRoomBookingPdfHtml(data, settings);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  }, 350);
}
