import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Simple sliding-window in-memory rate limiter for public booking & lookup endpoints
interface RateBucket {
  timestamps: number[];
}

function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, RateBucket>();
  // Periodic cleanup to prevent unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, bucket] of buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, windowMs);
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.socket.remoteAddress) || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const bucket = buckets.get(ip) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a few minutes before trying again.',
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    next();
  };
}

function normalizeMobile(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '');
}

function computeLookupKey(bookingId: string, mobile: string): string {
  return crypto
    .createHash('sha256')
    .update(`${bookingId.trim().toUpperCase()}::${mobile.trim()}`)
    .digest('hex');
}

function generateBookingId(): string {
  const year = new Date().getFullYear();
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `RSSC-${year}-${suffix}`;
}

function isSafeString(val: unknown, maxLen: number): val is string {
  return typeof val === 'string' && val.length <= maxLen;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  const bookingRateLimit = createRateLimiter(15 * 60 * 1000, 50);
  const lookupRateLimit = createRateLimiter(15 * 60 * 1000, 60);
  const uploadValidateRateLimit = createRateLimiter(15 * 60 * 1000, 80);

  // Server-side idempotency cache (10-min TTL) so repeated clicks/retries never spawn duplicate Booking IDs
  const idempotencyCache = new Map<string, { bookingId: string; expiresAt: number }>();
  const idempotencyCleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of idempotencyCache.entries()) {
      if (entry.expiresAt <= now) {
        idempotencyCache.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  idempotencyCleanup.unref();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'riddhi-siddhi-yatra-club' });
  });

  // Backend upload security gate: enforces strict 20 MB max per file across ALL sections,
  // filename extensions, MIME allowlist, and binary magic bytes to block executables/scripts/spoofed files.
  const MAX_FILE_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB max per file
  const BLOCKED_EXTENSIONS = new Set([
    '.exe', '.msi', '.bat', '.cmd', '.sh', '.ps1', '.js', '.mjs', '.cjs',
    '.html', '.htm', '.svg', '.php', '.py', '.rb', '.jar', '.apk', '.dll',
    '.scr', '.com', '.vbs', '.hta', '.pif', '.cpl',
  ]);

  app.post('/api/uploads/validate', uploadValidateRateLimit, (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ valid: false, error: 'Invalid upload validation request.' });
        return;
      }

      const fileName = isSafeString(body.fileName, 200) ? body.fileName.trim() : '';
      const mimeType = isSafeString(body.mimeType, 80) ? body.mimeType.trim().toLowerCase() : '';
      const sizeBytes = typeof body.sizeBytes === 'number' && Number.isFinite(body.sizeBytes) ? body.sizeBytes : -1;
      const purpose =
        body.purpose === 'public_image' || body.purpose === 'admin_video'
          ? body.purpose
          : 'customer_document';
      const headerBase64 = isSafeString(body.headerBase64, 256) ? body.headerBase64.trim() : '';

      if (!fileName) {
        res.status(400).json({ valid: false, error: 'File name is missing.' });
        return;
      }

      const lowerName = fileName.toLowerCase();
      const dotIdx = lowerName.lastIndexOf('.');
      const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
      if (BLOCKED_EXTENSIONS.has(ext) || lowerName.includes('.exe.') || lowerName.includes('.php.')) {
        res.status(400).json({
          valid: false,
          error: 'Executable, script, and HTML files are blocked for security.',
        });
        return;
      }

      const maxBytes = MAX_FILE_UPLOAD_BYTES;
      if (sizeBytes <= 0) {
        res.status(400).json({ valid: false, error: 'Selected file appears to be empty.' });
        return;
      }
      if (sizeBytes > maxBytes) {
        res.status(400).json({
          valid: false,
          code: 'file-size-exceeded',
          error: 'Maximum file size allowed: 20 MB per file.',
        });
        return;
      }

      const allowedByPurpose: Record<string, Set<string>> = {
        customer_document: new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
        public_image: new Set(['image/jpeg', 'image/png', 'image/webp']),
        admin_video: new Set(['video/mp4', 'video/webm']),
      };
      const allowedSet = allowedByPurpose[purpose];
      if (!allowedSet.has(mimeType)) {
        const expected =
          purpose === 'admin_video'
            ? 'MP4 or WEBM video'
            : purpose === 'public_image'
              ? 'JPG, PNG, or WEBP image'
              : 'PDF, JPG, PNG, or WEBP file';
        res.status(400).json({
          valid: false,
          error: `Unsupported file type. Please upload a valid ${expected}.`,
        });
        return;
      }

      if (headerBase64) {
        const bytes = Buffer.from(headerBase64, 'base64');
        const asciiHead = bytes.toString('utf8', 0, Math.min(bytes.length, 32)).trimStart().toLowerCase();

        // Reject executables (Windows PE MZ, Linux ELF) and scripts/HTML/SVG
        if (
          (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) ||
          (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) ||
          asciiHead.startsWith('#!') ||
          asciiHead.startsWith('<html') ||
          asciiHead.startsWith('<!doctype') ||
          asciiHead.startsWith('<script') ||
          asciiHead.startsWith('<svg') ||
          asciiHead.startsWith('<?php')
        ) {
          res.status(400).json({
            valid: false,
            error: 'Blocked suspicious or executable file signature.',
          });
          return;
        }

        // Verify magic bytes match declared MIME type
        let signatureValid = false;
        if (mimeType === 'image/jpeg') {
          signatureValid = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
        } else if (mimeType === 'image/png') {
          signatureValid =
            bytes.length >= 8 &&
            bytes[0] === 0x89 &&
            bytes[1] === 0x50 &&
            bytes[2] === 0x4e &&
            bytes[3] === 0x47 &&
            bytes[4] === 0x0d &&
            bytes[5] === 0x0a &&
            bytes[6] === 0x1a &&
            bytes[7] === 0x0a;
        } else if (mimeType === 'image/webp') {
          signatureValid =
            bytes.length >= 12 &&
            bytes.toString('ascii', 0, 4) === 'RIFF' &&
            bytes.toString('ascii', 8, 12) === 'WEBP';
        } else if (mimeType === 'application/pdf') {
          signatureValid = bytes.length >= 5 && bytes.toString('ascii', 0, 5) === '%PDF-';
        } else if (mimeType === 'video/mp4') {
          signatureValid = bytes.length >= 8 && bytes.toString('ascii', 4, 8) === 'ftyp';
        } else if (mimeType === 'video/webm') {
          signatureValid =
            bytes.length >= 4 &&
            bytes[0] === 0x1a &&
            bytes[1] === 0x45 &&
            bytes[2] === 0xdf &&
            bytes[3] === 0xa3;
        }

        if (!signatureValid) {
          res.status(400).json({
            valid: false,
            error: 'File content does not match its file format. Please select a genuine file.',
          });
          return;
        }
      }

      res.json({ valid: true, maxBytes, purpose, mimeType });
    } catch {
      res.status(500).json({ valid: false, error: 'Unable to validate upload right now.' });
    }
  });

  // Server-side booking preparation: validates inputs, computes pricing, issues idempotent Booking ID & UPI QR
  app.post('/api/bookings/prepare', bookingRateLimit, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid request payload.' });
        return;
      }

      const customerName = isSafeString(body.customerName, 120) ? body.customerName.trim() : '';
      const mobile = normalizeMobile(body.mobile);
      const bookingDate = isSafeString(body.bookingDate, 10) ? body.bookingDate.trim() : '';
      const pricingUnit = isSafeString(body.pricingUnit, 30) ? body.pricingUnit : 'per_person';
      const unitPrice = typeof body.unitPrice === 'number' && Number.isFinite(body.unitPrice) && body.unitPrice >= 0 ? body.unitPrice : 0;
      const additionalChargesPerBooking =
        typeof body.additionalCharges === 'number' && Number.isFinite(body.additionalCharges) && body.additionalCharges >= 0
          ? body.additionalCharges
          : 0;
      const adults = typeof body.adults === 'number' && Number.isInteger(body.adults) ? body.adults : 1;
      const children = typeof body.children === 'number' && Number.isInteger(body.children) ? body.children : 0;
      const rentalDays = typeof body.rentalDays === 'number' && Number.isInteger(body.rentalDays) ? body.rentalDays : 1;
      const paymentOption = body.paymentOption === 'advance' || body.paymentOption === 'inquiry' ? body.paymentOption : 'full';
      const advancePercent =
        typeof body.advancePaymentPercent === 'number' && body.advancePaymentPercent >= 0 && body.advancePaymentPercent <= 100
          ? body.advancePaymentPercent
          : 30;
      const allowPartial = Boolean(body.allowPartialPayment);
      const idempotencyKey =
        isSafeString(body.idempotencyKey, 80) && /^[a-zA-Z0-9_\-]{8,80}$/.test(body.idempotencyKey)
          ? body.idempotencyKey
          : '';

      if (customerName.length < 2) {
        res.status(400).json({ error: 'Please enter a valid full name.' });
        return;
      }
      if (!/^[0-9]{10,15}$/.test(mobile)) {
        res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
        return;
      }
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(bookingDate)) {
        res.status(400).json({ error: 'Please select a valid booking date.' });
        return;
      }
      if (adults < 1 || adults > 100 || children < 0 || children > 100) {
        res.status(400).json({ error: 'Guest count must be between 1 and 100.' });
        return;
      }
      if (rentalDays < 1 || rentalDays > 90) {
        res.status(400).json({ error: 'Rental duration must be between 1 and 90 days.' });
        return;
      }

      const isCamping = Boolean(body.isCamping);
      const isScooty = Boolean(body.isScooty);
      const totalGuests = adults + children;
      let subtotal = 0;
      if (pricingUnit === 'per_person') {
        subtotal = isCamping
          ? Math.round(unitPrice * totalGuests * rentalDays)
          : Math.round(unitPrice * totalGuests);
      } else if (pricingUnit === 'per_day') {
        subtotal = isScooty
          ? Math.round(unitPrice * rentalDays)
          : Math.round(unitPrice * rentalDays * Math.max(1, adults));
      } else if (pricingUnit === 'per_hour') {
        subtotal = Math.round(unitPrice * rentalDays);
      } else {
        // per_package or service_charge
        subtotal = Math.round(unitPrice);
      }

      const additionalCharges = Math.round(additionalChargesPerBooking);
      let discountAmount = 0;
      if (body.offer && typeof body.offer === 'object') {
        const minAmt = typeof body.offer.minBookingAmount === 'number' ? body.offer.minBookingAmount : 0;
        const val = typeof body.offer.discountValue === 'number' && body.offer.discountValue > 0 ? body.offer.discountValue : 0;
        if (subtotal + additionalCharges >= minAmt) {
          if (body.offer.discountType === 'percentage') {
            discountAmount = Math.round(((subtotal + additionalCharges) * Math.min(val, 90)) / 100);
          } else if (body.offer.discountType === 'flat') {
            discountAmount = Math.round(Math.min(val, subtotal + additionalCharges));
          }
        }
      }

      const totalAmount = Math.max(0, subtotal + additionalCharges - discountAmount);
      let payableNowAmount = totalAmount;
      if (totalAmount === 0 || paymentOption === 'inquiry') {
        payableNowAmount = 0;
      } else if (paymentOption === 'advance' && allowPartial && advancePercent > 0 && advancePercent < 100) {
        payableNowAmount = Math.max(1, Math.round((totalAmount * advancePercent) / 100));
      }

      let bookingId: string;
      const cached = idempotencyKey ? idempotencyCache.get(idempotencyKey) : undefined;
      if (cached && cached.expiresAt > Date.now()) {
        bookingId = cached.bookingId;
      } else if (
        isSafeString(body.existingBookingId, 32) &&
        /^RSSC-[0-9]{4}-[A-Z0-9]{5,10}$/.test(body.existingBookingId)
      ) {
        bookingId = body.existingBookingId;
      } else {
        bookingId = generateBookingId();
      }

      if (idempotencyKey) {
        idempotencyCache.set(idempotencyKey, {
          bookingId,
          expiresAt: Date.now() + 10 * 60 * 1000,
        });
      }

      const lookupKey = computeLookupKey(bookingId, mobile);

      const upiId = isSafeString(body.upiId, 120) ? body.upiId.trim() : '';
      const upiDisplayName = isSafeString(body.upiDisplayName, 120)
        ? body.upiDisplayName.trim()
        : 'Riddhi Siddhi Yatra Club';

      let upiUri = '';
      let qrDataUrl = '';

      if (upiId && /^[a-zA-Z0-9.\-_]{2,80}@[a-zA-Z0-9.\-_]{2,40}$/.test(upiId) && payableNowAmount > 0) {
        const params = new URLSearchParams({
          pa: upiId,
          pn: upiDisplayName,
          am: payableNowAmount.toFixed(2),
          cu: 'INR',
          tn: `Booking ${bookingId}`,
        });
        upiUri = `upi://pay?${params.toString()}`;
        qrDataUrl = await QRCode.toDataURL(upiUri, {
          width: 320,
          margin: 2,
          color: { dark: '#0B2545', light: '#FFFFFF' },
        });
      }

      res.json({
        bookingId,
        lookupKey,
        subtotal,
        additionalCharges,
        discountAmount,
        totalAmount,
        payableNowAmount,
        upiUri,
        qrDataUrl,
      });
    } catch (err) {
      console.error('Error preparing booking:', err);
      res.status(500).json({ error: 'Unable to prepare booking right now. Please try again.' });
    }
  });

  // Rate-limited lookup key hashing for "Track My Booking" (supports RSSC-* travel, RSBR-* bike rental, and RSRM-* room booking IDs)
  app.post('/api/lookup/hash', lookupRateLimit, (req, res) => {
    const bookingId = isSafeString(req.body?.bookingId, 32) ? req.body.bookingId.trim().toUpperCase() : '';
    const mobile = normalizeMobile(req.body?.mobile);

    if (!/^(RSSC|RSBR|RSRM)-[0-9]{4}-[A-Z0-9]{5,10}$/.test(bookingId)) {
      res.status(400).json({ error: 'Invalid Booking ID format. Example: RSSC-2026-AB12CD, RSBR-2026-AB12CD, or RSRM-2026-AB12CD' });
      return;
    }
    if (!/^[0-9]{10,15}$/.test(mobile)) {
      res.status(400).json({ error: 'Please enter the 10-digit registered mobile number.' });
      return;
    }

    const lookupKey = computeLookupKey(bookingId, mobile);
    res.json({ bookingId, lookupKey });
  });

  // ===========================================================================
  // DEDICATED BIKE & SCOOTY RENTAL SERVER APIs (Availability + Pricing + IDs)
  // ===========================================================================
  const rentalIdempotencyCache = new Map<string, { bookingId: string; expiresAt: number }>();
  const rentalSlotHolds = new Map<string, { bookingId: string; idempotencyKey: string; expiresAt: number }>();

  const rentalCleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rentalIdempotencyCache.entries()) {
      if (entry.expiresAt <= now) rentalIdempotencyCache.delete(key);
    }
    for (const [key, entry] of rentalSlotHolds.entries()) {
      if (entry.expiresAt <= now) rentalSlotHolds.delete(key);
    }
  }, 5 * 60 * 1000);
  rentalCleanup.unref();

  function generateRentalBookingId(): string {
    const year = new Date().getFullYear();
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    return `RSBR-${year}-${suffix}`;
  }

  function enumerateDateRange(startDate: string, returnDate: string): string[] {
    const dates: string[] = [];
    const cursor = new Date(`${startDate}T00:00:00Z`);
    const end = new Date(`${returnDate}T00:00:00Z`);
    if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime()) || end < cursor) {
      return dates;
    }
    let guard = 0;
    while (cursor <= end && guard < 62) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard += 1;
    }
    return dates;
  }

  app.post('/api/bike-rental/prepare', bookingRateLimit, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid bike rental request payload.' });
        return;
      }

      const vehicleId = isSafeString(body.vehicleId, 128) && /^[a-zA-Z0-9_\-]+$/.test(body.vehicleId) ? body.vehicleId : '';
      const customerName = isSafeString(body.customerName, 120) ? body.customerName.trim() : '';
      const mobile = normalizeMobile(body.mobile);
      const whatsapp = normalizeMobile(body.whatsapp || body.mobile);
      const currentAddress = isSafeString(body.currentAddress, 400) ? body.currentAddress.trim() : '';
      const riderAge = typeof body.riderAge === 'number' && Number.isInteger(body.riderAge) ? body.riderAge : 0;
      const minAge = typeof body.minAge === 'number' && Number.isInteger(body.minAge) ? Math.max(18, body.minAge) : 18;
      const startDate = isSafeString(body.startDate, 10) ? body.startDate.trim() : '';
      const startTime = isSafeString(body.startTime, 20) ? body.startTime.trim() : '09:00';
      const returnDate = isSafeString(body.returnDate, 10) ? body.returnDate.trim() : '';
      const returnTime = isSafeString(body.returnTime, 20) ? body.returnTime.trim() : '09:00';
      const requiresDrivingLicence = Boolean(body.requiresDrivingLicence);
      const drivingLicenceNumber = isSafeString(body.drivingLicenceNumber, 40)
        ? body.drivingLicenceNumber.trim().toUpperCase()
        : '';

      if (!vehicleId) {
        res.status(400).json({ error: 'Please select a valid vehicle.' });
        return;
      }
      if (customerName.length < 2) {
        res.status(400).json({ error: 'Please enter customer full name.' });
        return;
      }
      if (!/^[0-9]{10,15}$/.test(mobile)) {
        res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
        return;
      }
      if (!/^[0-9]{10,15}$/.test(whatsapp)) {
        res.status(400).json({ error: 'Please enter a valid 10-digit WhatsApp number.' });
        return;
      }
      if (currentAddress.length < 5) {
        res.status(400).json({ error: 'Please enter your current address or Rishikesh hotel/stay address.' });
        return;
      }
      if (riderAge < minAge || riderAge > 85) {
        res.status(400).json({ error: `Rider must be at least ${minAge} years old for this vehicle.` });
        return;
      }
      if (requiresDrivingLicence) {
        const dlClean = drivingLicenceNumber.replace(/[\s\-]/g, '');
        if (dlClean.length < 6 || !/^[A-Z0-9]{6,25}$/.test(dlClean)) {
          res.status(400).json({ error: 'Please enter a valid Driving Licence number (e.g. UK0720220012345).' });
          return;
        }
      }
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(startDate) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(returnDate)) {
        res.status(400).json({ error: 'Please select valid pickup and return dates.' });
        return;
      }

      const normalizedStartTime = /^\d{2}:\d{2}$/.test(startTime) ? startTime : '09:00';
      const normalizedReturnTime = /^\d{2}:\d{2}$/.test(returnTime) ? returnTime : '09:00';
      const startMs = Date.parse(`${startDate}T${normalizedStartTime}:00Z`);
      const returnMs = Date.parse(`${returnDate}T${normalizedReturnTime}:00Z`);
      if (Number.isNaN(startMs) || Number.isNaN(returnMs) || returnMs <= startMs) {
        res.status(400).json({ error: 'Return date & time must be after pickup date & time.' });
        return;
      }

      const lockedDates = enumerateDateRange(startDate, returnDate);
      if (lockedDates.length === 0 || lockedDates.length > 60) {
        res.status(400).json({ error: 'Rental duration must be between 1 and 60 days.' });
        return;
      }

      const idempotencyKey =
        isSafeString(body.idempotencyKey, 80) && /^[a-zA-Z0-9_\-]{8,80}$/.test(body.idempotencyKey)
          ? body.idempotencyKey
          : '';

      // Server-side overlap check against Firestore locked dates + live in-memory concurrency holds
      const unavailableSet = new Set<string>(
        Array.isArray(body.unavailableDates)
          ? body.unavailableDates.filter((d: unknown): d is string => typeof d === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d))
          : []
      );

      const now = Date.now();
      const conflictingDates: string[] = [];
      for (const d of lockedDates) {
        if (unavailableSet.has(d)) {
          conflictingDates.push(d);
          continue;
        }
        const holdKey = `${vehicleId}::${d}`;
        const hold = rentalSlotHolds.get(holdKey);
        if (hold && hold.expiresAt > now && hold.idempotencyKey !== idempotencyKey) {
          conflictingDates.push(d);
        }
      }

      if (conflictingDates.length > 0) {
        res.status(409).json({
          error: `This vehicle is already booked or blocked on ${conflictingDates.join(', ')}. Please pick different dates or another available vehicle.`,
          conflictingDates,
        });
        return;
      }

      const perDayPrice =
        typeof body.perDayPrice === 'number' && Number.isFinite(body.perDayPrice) && body.perDayPrice >= 0
          ? body.perDayPrice
          : 0;
      const perHourPrice =
        typeof body.perHourPrice === 'number' && Number.isFinite(body.perHourPrice) && body.perHourPrice >= 0
          ? body.perHourPrice
          : 0;
      const securityDeposit =
        typeof body.securityDeposit === 'number' && Number.isFinite(body.securityDeposit) && body.securityDeposit >= 0
          ? Math.round(body.securityDeposit)
          : 0;
      const additionalCharges =
        typeof body.additionalCharges === 'number' && Number.isFinite(body.additionalCharges) && body.additionalCharges >= 0
          ? Math.round(body.additionalCharges)
          : 0;

      const durationHours = Math.max(1, Math.ceil((returnMs - startMs) / (1000 * 60 * 60)));
      const durationDays = Math.max(1, Math.ceil(durationHours / 24));
      const requestedMode = body.billingMode === 'hourly' ? 'hourly' : 'daily';
      const billingMode: 'daily' | 'hourly' =
        requestedMode === 'hourly' && perHourPrice > 0 && durationHours <= 12 ? 'hourly' : 'daily';

      const rentalCharges =
        billingMode === 'hourly'
          ? Math.round(perHourPrice * durationHours)
          : Math.round(perDayPrice * durationDays);

      // Discount applies only to rental + additional charges, never reducing refundable security deposit
      let discountAmount = 0;
      if (body.offer && typeof body.offer === 'object') {
        const minAmt = typeof body.offer.minBookingAmount === 'number' ? body.offer.minBookingAmount : 0;
        const val = typeof body.offer.discountValue === 'number' && body.offer.discountValue > 0 ? body.offer.discountValue : 0;
        if (rentalCharges + additionalCharges >= minAmt) {
          if (body.offer.discountType === 'percentage') {
            discountAmount = Math.round(((rentalCharges + additionalCharges) * Math.min(val, 90)) / 100);
          } else if (body.offer.discountType === 'flat') {
            discountAmount = Math.round(Math.min(val, rentalCharges + additionalCharges));
          }
        }
      }

      const netRentalAmount = Math.max(0, rentalCharges + additionalCharges - discountAmount);
      const totalRequired = netRentalAmount + securityDeposit;

      const allowPartial = Boolean(body.allowPartialPayment);
      const advancePercent =
        typeof body.advancePaymentPercent === 'number' && body.advancePaymentPercent >= 0 && body.advancePaymentPercent <= 100
          ? body.advancePaymentPercent
          : 30;
      const advancePayment =
        allowPartial && advancePercent > 0 && advancePercent < 100 && netRentalAmount > 0
          ? Math.max(1, Math.round((netRentalAmount * advancePercent) / 100))
          : netRentalAmount;
      const remainingAmount = Math.max(0, totalRequired - advancePayment);

      let bookingId: string;
      const cached = idempotencyKey ? rentalIdempotencyCache.get(idempotencyKey) : undefined;
      if (cached && cached.expiresAt > now) {
        bookingId = cached.bookingId;
      } else {
        bookingId = generateRentalBookingId();
      }

      const expiresAt = now + 10 * 60 * 1000;
      if (idempotencyKey) {
        rentalIdempotencyCache.set(idempotencyKey, { bookingId, expiresAt });
        for (const d of lockedDates) {
          rentalSlotHolds.set(`${vehicleId}::${d}`, { bookingId, idempotencyKey, expiresAt });
        }
      }

      const lookupKey = computeLookupKey(bookingId, mobile);
      const upiId = isSafeString(body.upiId, 120) ? body.upiId.trim() : '';
      const upiDisplayName = isSafeString(body.upiDisplayName, 120)
        ? body.upiDisplayName.trim()
        : 'Riddhi Siddhi Yatra Club';

      let upiUri = '';
      let qrDataUrl = '';
      if (upiId && /^[a-zA-Z0-9.\-_]{2,80}@[a-zA-Z0-9.\-_]{2,40}$/.test(upiId) && advancePayment > 0) {
        const params = new URLSearchParams({
          pa: upiId,
          pn: upiDisplayName,
          am: advancePayment.toFixed(2),
          cu: 'INR',
          tn: `Bike Rental ${bookingId}`,
        });
        upiUri = `upi://pay?${params.toString()}`;
        qrDataUrl = await QRCode.toDataURL(upiUri, {
          width: 300,
          margin: 2,
          color: { dark: '#0B2545', light: '#FFFFFF' },
        });
      }

      res.json({
        bookingId,
        lookupKey,
        billingMode,
        durationDays,
        durationHours,
        lockedDates,
        rentalCharges,
        additionalCharges,
        discountAmount,
        securityDeposit,
        totalRequired,
        advancePayment,
        remainingAmount,
        upiUri,
        qrDataUrl,
      });
    } catch (err) {
      console.error('Error preparing bike rental booking:', err);
      res.status(500).json({ error: 'Unable to prepare bike rental request right now. Please try again.' });
    }
  });

  app.post('/api/bike-rental/lookup-hash', lookupRateLimit, (req, res) => {
    const bookingId = isSafeString(req.body?.bookingId, 32) ? req.body.bookingId.trim().toUpperCase() : '';
    const mobile = normalizeMobile(req.body?.mobile);

    if (!/^RSBR-[0-9]{4}-[A-Z0-9]{5,10}$/.test(bookingId)) {
      res.status(400).json({ error: 'Invalid Bike Rental Booking ID format. Example: RSBR-2026-AB12CD' });
      return;
    }
    if (!/^[0-9]{10,15}$/.test(mobile)) {
      res.status(400).json({ error: 'Please enter the 10-digit registered mobile number.' });
      return;
    }

    const lookupKey = computeLookupKey(bookingId, mobile);
    res.json({ bookingId, lookupKey });
  });

  // ===========================================================================
  // DEDICATED ROOM BOOKING SERVER APIs (Real Inventory + Overlap Check + UPI QR)
  // ===========================================================================
  const roomIdempotencyCache = new Map<string, { bookingId: string; expiresAt: number }>();
  const roomSlotHolds = new Map<string, { bookingId: string; idempotencyKey: string; expiresAt: number }>();

  const roomCleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of roomIdempotencyCache.entries()) {
      if (entry.expiresAt <= now) roomIdempotencyCache.delete(key);
    }
    for (const [key, entry] of roomSlotHolds.entries()) {
      if (entry.expiresAt <= now) roomSlotHolds.delete(key);
    }
  }, 5 * 60 * 1000);
  roomCleanup.unref();

  function generateRoomBookingId(): string {
    const year = new Date().getFullYear();
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    return `RSRM-${year}-${suffix}`;
  }

  function enumerateStayNights(checkInDate: string, checkOutDate: string): string[] {
    const nights: string[] = [];
    const cursor = new Date(`${checkInDate}T00:00:00Z`);
    const end = new Date(`${checkOutDate}T00:00:00Z`);
    if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime()) || end <= cursor) {
      return nights;
    }
    let guard = 0;
    while (cursor < end && guard < 61) {
      nights.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard += 1;
    }
    return nights;
  }

  app.post('/api/rooms/prepare', bookingRateLimit, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid room booking request payload.' });
        return;
      }

      const roomId = isSafeString(body.roomId, 128) && /^[a-zA-Z0-9_\-]+$/.test(body.roomId) ? body.roomId : '';
      const customerName = isSafeString(body.customerName, 120) ? body.customerName.trim() : '';
      const mobile = normalizeMobile(body.mobile);
      const checkInDate = isSafeString(body.checkInDate, 10) ? body.checkInDate.trim() : '';
      const checkOutDate = isSafeString(body.checkOutDate, 10) ? body.checkOutDate.trim() : '';
      const totalRooms =
        typeof body.totalRooms === 'number' && Number.isInteger(body.totalRooms) && body.totalRooms >= 1 && body.totalRooms <= 100
          ? body.totalRooms
          : 0;
      const maxGuestsPerRoom =
        typeof body.maxGuestsPerRoom === 'number' && Number.isInteger(body.maxGuestsPerRoom) && body.maxGuestsPerRoom >= 1 && body.maxGuestsPerRoom <= 20
          ? body.maxGuestsPerRoom
          : 0;
      const roomsBooked =
        typeof body.roomsBooked === 'number' && Number.isInteger(body.roomsBooked) ? body.roomsBooked : 0;
      const guests =
        typeof body.guests === 'number' && Number.isInteger(body.guests) ? body.guests : 0;

      if (!roomId || totalRooms < 1 || maxGuestsPerRoom < 1) {
        res.status(400).json({ error: 'Please select a valid room.' });
        return;
      }
      if (customerName.length < 2) {
        res.status(400).json({ error: 'Please enter customer full name.' });
        return;
      }
      if (!/^[0-9]{10,15}$/.test(mobile)) {
        res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
        return;
      }
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(checkInDate) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(checkOutDate)) {
        res.status(400).json({ error: 'Please select valid check-in and check-out dates.' });
        return;
      }
      if (checkOutDate <= checkInDate) {
        res.status(400).json({ error: 'Check-out date must be after check-in date.' });
        return;
      }

      const stayNights = enumerateStayNights(checkInDate, checkOutDate);
      if (stayNights.length < 1 || stayNights.length > 60) {
        res.status(400).json({ error: 'Room stay duration must be between 1 and 60 nights.' });
        return;
      }

      const maintenanceRooms =
        typeof body.maintenanceRooms === 'number' &&
        Number.isInteger(body.maintenanceRooms) &&
        body.maintenanceRooms >= 0 &&
        body.maintenanceRooms <= totalRooms
          ? body.maintenanceRooms
          : 0;
      const effectiveTotalRooms = Math.max(0, totalRooms - maintenanceRooms);

      if (effectiveTotalRooms < 1) {
        res.status(409).json({
          error: 'All units of this room are currently under maintenance.',
          availableRooms: 0,
        });
        return;
      }

      if (roomsBooked < 1 || roomsBooked > effectiveTotalRooms) {
        res.status(400).json({
          error: `You can book between 1 and ${effectiveTotalRooms} room${effectiveTotalRooms > 1 ? 's' : ''} of this type.`,
        });
        return;
      }

      const maxAllowedGuests = maxGuestsPerRoom * roomsBooked;
      if (guests < 1 || guests > maxAllowedGuests) {
        res.status(400).json({
          error: `Maximum ${maxAllowedGuests} guest${maxAllowedGuests > 1 ? 's' : ''} allowed for ${roomsBooked} room${roomsBooked > 1 ? 's' : ''} (${maxGuestsPerRoom} guests per room). Please increase the number of rooms.`,
        });
        return;
      }

      const idempotencyKey =
        isSafeString(body.idempotencyKey, 80) && /^[a-zA-Z0-9_\-]{8,80}$/.test(body.idempotencyKey)
          ? body.idempotencyKey
          : '';

      // Parse existing Firestore allocations for this room
      const adminBlockedDates = new Set<string>();
      const occupiedUnitsByDate = new Map<string, Set<number>>();

      if (Array.isArray(body.occupiedAllocations)) {
        for (const item of body.occupiedAllocations) {
          if (!item || typeof item !== 'object') continue;
          const date = typeof item.date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(item.date) ? item.date : '';
          if (!date) continue;
          if (item.source === 'admin_block' || item.unitNumber === 0) {
            adminBlockedDates.add(date);
            continue;
          }
          if (typeof item.unitNumber === 'number' && Number.isInteger(item.unitNumber) && item.unitNumber >= 1) {
            let set = occupiedUnitsByDate.get(date);
            if (!set) {
              set = new Set<number>();
              occupiedUnitsByDate.set(date, set);
            }
            set.add(item.unitNumber);
          }
        }
      }

      const now = Date.now();
      const unavailableDates: string[] = [];
      let minAvailableAcrossStay = effectiveTotalRooms;
      const allocatedSlots: Array<{ id: string; roomId: string; date: string; unitNumber: number }> = [];

      for (const nightDate of stayNights) {
        if (adminBlockedDates.has(nightDate)) {
          unavailableDates.push(nightDate);
          minAvailableAcrossStay = 0;
          continue;
        }

        const takenUnits = new Set<number>(occupiedUnitsByDate.get(nightDate) || []);
        for (let u = 1; u <= effectiveTotalRooms; u++) {
          const holdKey = `${roomId}::${nightDate}::u${u}`;
          const hold = roomSlotHolds.get(holdKey);
          if (hold && hold.expiresAt > now && hold.idempotencyKey !== idempotencyKey) {
            takenUnits.add(u);
          }
        }

        const freeUnits: number[] = [];
        for (let u = 1; u <= effectiveTotalRooms; u++) {
          if (!takenUnits.has(u)) freeUnits.push(u);
        }

        minAvailableAcrossStay = Math.min(minAvailableAcrossStay, freeUnits.length);

        if (freeUnits.length < roomsBooked) {
          unavailableDates.push(nightDate);
          continue;
        }

        for (let i = 0; i < roomsBooked; i++) {
          const unitNumber = freeUnits[i];
          allocatedSlots.push({
            id: `${roomId}_${nightDate}_u${unitNumber}`,
            roomId,
            date: nightDate,
            unitNumber,
          });
        }
      }

      if (unavailableDates.length > 0) {
        res.status(409).json({
          error:
            minAvailableAcrossStay === 0
              ? `This room is sold out or blocked on ${unavailableDates.join(', ')}. Please choose different dates or another available room.`
              : `Only ${minAvailableAcrossStay} room${minAvailableAcrossStay > 1 ? 's' : ''} available for your dates (insufficient on ${unavailableDates.join(', ')}).`,
          unavailableDates,
          availableRooms: minAvailableAcrossStay,
        });
        return;
      }

      const pricePerNight =
        typeof body.pricePerNight === 'number' && Number.isFinite(body.pricePerNight) && body.pricePerNight >= 0
          ? body.pricePerNight
          : 0;
      const weekendPrice =
        typeof body.weekendPrice === 'number' && Number.isFinite(body.weekendPrice) && body.weekendPrice > 0
          ? body.weekendPrice
          : 0;
      const seasonalPrice =
        typeof body.seasonalPrice === 'number' && Number.isFinite(body.seasonalPrice) && body.seasonalPrice > 0
          ? body.seasonalPrice
          : 0;
      const seasonalPriceActive = Boolean(body.seasonalPriceActive && seasonalPrice > 0);
      const specialDiscountPercent =
        typeof body.specialDiscountPercent === 'number' && Number.isFinite(body.specialDiscountPercent)
          ? Math.max(0, Math.min(90, body.specialDiscountPercent))
          : 0;
      const extraGuestCharge =
        typeof body.extraGuestCharge === 'number' && Number.isFinite(body.extraGuestCharge) && body.extraGuestCharge > 0
          ? body.extraGuestCharge
          : 0;
      const additionalChargesPerRoom =
        typeof body.additionalCharges === 'number' && Number.isFinite(body.additionalCharges) && body.additionalCharges >= 0
          ? body.additionalCharges
          : 0;

      const nights = stayNights.length;
      let perRoomStayTotal = 0;
      for (const nightDate of stayNights) {
        const day = new Date(`${nightDate}T00:00:00Z`).getUTCDay();
        const isWeekend = day === 5 || day === 6;
        if (seasonalPriceActive) {
          perRoomStayTotal += seasonalPrice;
        } else if (isWeekend && weekendPrice > 0) {
          perRoomStayTotal += weekendPrice;
        } else {
          perRoomStayTotal += pricePerNight;
        }
      }

      const roomCharges = Math.round(perRoomStayTotal * roomsBooked);
      const baseGuestsPerRoom = Math.min(2, Math.max(1, maxGuestsPerRoom));
      const extraGuests = extraGuestCharge > 0 ? Math.max(0, guests - baseGuestsPerRoom * roomsBooked) : 0;
      const extraGuestCharges = Math.round(extraGuests * extraGuestCharge * nights);
      const additionalCharges = Math.round(additionalChargesPerRoom * roomsBooked) + extraGuestCharges;

      const specialDiscount = specialDiscountPercent > 0 ? Math.round((roomCharges * specialDiscountPercent) / 100) : 0;
      const afterSpecial = Math.max(0, roomCharges + additionalCharges - specialDiscount);

      let promoDiscount = 0;
      if (body.offer && typeof body.offer === 'object') {
        const minAmt = typeof body.offer.minBookingAmount === 'number' ? body.offer.minBookingAmount : 0;
        const val = typeof body.offer.discountValue === 'number' && body.offer.discountValue > 0 ? body.offer.discountValue : 0;
        if (afterSpecial >= minAmt) {
          if (body.offer.discountType === 'percentage') {
            promoDiscount = Math.round((afterSpecial * Math.min(val, 90)) / 100);
          } else if (body.offer.discountType === 'flat') {
            promoDiscount = Math.round(Math.min(val, afterSpecial));
          }
        }
      }

      const discountAmount = specialDiscount + promoDiscount;
      const totalAmount = Math.max(0, roomCharges + additionalCharges - discountAmount);
      const allowPartial = Boolean(body.allowPartialPayment);
      const advancePercent =
        typeof body.advancePaymentPercent === 'number' && body.advancePaymentPercent >= 0 && body.advancePaymentPercent <= 100
          ? body.advancePaymentPercent
          : 30;
      const requestedOption = body.paymentOption === 'advance' ? 'advance' : 'full';
      const paymentOption: 'full' | 'advance' =
        requestedOption === 'advance' && allowPartial && advancePercent > 0 && advancePercent < 100
          ? 'advance'
          : 'full';

      const advancePayment =
        paymentOption === 'advance' && totalAmount > 0
          ? Math.max(1, Math.round((totalAmount * advancePercent) / 100))
          : totalAmount;
      const payableNowAmount = advancePayment;
      const remainingAmount = Math.max(0, totalAmount - payableNowAmount);

      let bookingId: string;
      const cached = idempotencyKey ? roomIdempotencyCache.get(idempotencyKey) : undefined;
      if (cached && cached.expiresAt > now) {
        bookingId = cached.bookingId;
      } else {
        bookingId = generateRoomBookingId();
      }

      const expiresAt = now + 10 * 60 * 1000;
      if (idempotencyKey) {
        roomIdempotencyCache.set(idempotencyKey, { bookingId, expiresAt });
        for (const slot of allocatedSlots) {
          roomSlotHolds.set(`${slot.roomId}::${slot.date}::u${slot.unitNumber}`, {
            bookingId,
            idempotencyKey,
            expiresAt,
          });
        }
      }

      const lookupKey = computeLookupKey(bookingId, mobile);
      const upiId = isSafeString(body.upiId, 120) ? body.upiId.trim() : '';
      const upiDisplayName = isSafeString(body.upiDisplayName, 120)
        ? body.upiDisplayName.trim()
        : 'Riddhi Siddhi Yatra Club';

      let upiUri = '';
      let qrDataUrl = '';
      if (upiId && /^[a-zA-Z0-9.\-_]{2,80}@[a-zA-Z0-9.\-_]{2,40}$/.test(upiId) && payableNowAmount > 0) {
        const params = new URLSearchParams({
          pa: upiId,
          pn: upiDisplayName,
          am: payableNowAmount.toFixed(2),
          cu: 'INR',
          tn: `Room Booking ${bookingId}`,
        });
        upiUri = `upi://pay?${params.toString()}`;
        qrDataUrl = await QRCode.toDataURL(upiUri, {
          width: 300,
          margin: 2,
          color: { dark: '#0B2545', light: '#FFFFFF' },
        });
      }

      res.json({
        bookingId,
        lookupKey,
        nights,
        stayNights,
        allocatedSlots,
        allocatedSlotIds: allocatedSlots.map((s) => s.id),
        roomCharges,
        additionalCharges,
        discountAmount,
        totalAmount,
        advancePayment,
        remainingAmount,
        payableNowAmount,
        paymentOption,
        upiUri,
        qrDataUrl,
      });
    } catch (err) {
      console.error('Error preparing room booking:', err);
      res.status(500).json({ error: 'Unable to prepare room booking right now. Please try again.' });
    }
  });

  app.post('/api/rooms/lookup-hash', lookupRateLimit, (req, res) => {
    const bookingId = isSafeString(req.body?.bookingId, 32) ? req.body.bookingId.trim().toUpperCase() : '';
    const mobile = normalizeMobile(req.body?.mobile);

    if (!/^RSRM-[0-9]{4}-[A-Z0-9]{5,10}$/.test(bookingId)) {
      res.status(400).json({ error: 'Invalid Room Booking ID format. Example: RSRM-2026-AB12CD' });
      return;
    }
    if (!/^[0-9]{10,15}$/.test(mobile)) {
      res.status(400).json({ error: 'Please enter the 10-digit registered mobile number.' });
      return;
    }

    const lookupKey = computeLookupKey(bookingId, mobile);
    res.json({ bookingId, lookupKey });
  });

  // ===========================================================================
  // FIREBASE STORAGE BUCKET DIAGNOSTICS & SECURE ADMIN VIDEO UPLOAD / STREAMING
  // ===========================================================================
  const AUTHORIZED_ADMIN_EMAILS = new Set([
    'godrikuop@gmail.com',
    'riddhisiddhiyatraclub@gmail.com',
  ]);

  interface FirebaseAppletConfig {
    projectId?: string;
    storageBucket?: string;
    apiKey?: string;
  }

  function loadFirebaseConfig(): FirebaseAppletConfig {
    try {
      const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      const raw = fs.readFileSync(cfgPath, 'utf8');
      return JSON.parse(raw) as FirebaseAppletConfig;
    } catch {
      return {};
    }
  }

  const firebaseCfg = loadFirebaseConfig();
  const FIREBASE_PROJECT_ID = firebaseCfg.projectId || '';
  const FIREBASE_STORAGE_BUCKET = firebaseCfg.storageBucket || '';
  const FIREBASE_WEB_API_KEY = firebaseCfg.apiKey || '';

  // Cached Firebase Storage bucket status check (real GCS HTTP probe, never invented bucket name)
  let storageStatusCache: {
    checkedAt: number;
    projectId: string;
    storageBucket: string;
    firebaseBucketExists: boolean;
    httpStatus: number;
    message: string;
  } | null = null;

  async function probeFirebaseStorageBucket(force = false) {
    const now = Date.now();
    if (!force && storageStatusCache && now - storageStatusCache.checkedAt < 60_000) {
      return storageStatusCache;
    }

    if (!FIREBASE_STORAGE_BUCKET) {
      storageStatusCache = {
        checkedAt: now,
        projectId: FIREBASE_PROJECT_ID,
        storageBucket: '',
        firebaseBucketExists: false,
        httpStatus: 0,
        message: 'No storageBucket is configured in firebase-applet-config.json.',
      };
      return storageStatusCache;
    }

    try {
      const probeUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(FIREBASE_STORAGE_BUCKET)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(probeUrl, { method: 'GET', signal: controller.signal });
      clearTimeout(timeout);

      // HTTP 404 specifically means the GCS bucket does not exist in this project.
      // HTTP 200 / 401 / 403 confirms the bucket exists and is reachable.
      const exists = res.status !== 404;
      storageStatusCache = {
        checkedAt: now,
        projectId: FIREBASE_PROJECT_ID,
        storageBucket: FIREBASE_STORAGE_BUCKET,
        firebaseBucketExists: exists,
        httpStatus: res.status,
        message: exists
          ? `Firebase Storage bucket (${FIREBASE_STORAGE_BUCKET}) is active and reachable.`
          : `Firebase Storage bucket (${FIREBASE_STORAGE_BUCKET}) has not been provisioned yet in Firebase project ${FIREBASE_PROJECT_ID} (HTTP 404).`,
      };
      return storageStatusCache;
    } catch {
      storageStatusCache = {
        checkedAt: now,
        projectId: FIREBASE_PROJECT_ID,
        storageBucket: FIREBASE_STORAGE_BUCKET,
        firebaseBucketExists: false,
        httpStatus: 0,
        message: `Could not reach Firebase Storage endpoint for ${FIREBASE_STORAGE_BUCKET}.`,
      };
      return storageStatusCache;
    }
  }

  app.get('/api/storage/status', async (req, res) => {
    const force = req.query.refresh === '1';
    const status = await probeFirebaseStorageBucket(force);
    res.json(status);
  });

  // Cached Firebase Phone Auth provider diagnostic (checks real Identity Toolkit status without sending any SMS)
  let phoneStatusCache: {
    projectId: string;
    phoneProviderEnabled: boolean | null;
    authorizedDomains: string[];
    checkedAt: number;
    detail: string;
  } | null = null;

  async function probeFirebasePhoneAuthStatus(force = false) {
    const now = Date.now();
    if (!force && phoneStatusCache && now - phoneStatusCache.checkedAt < 60_000) {
      return phoneStatusCache;
    }
    if (!FIREBASE_WEB_API_KEY || !FIREBASE_PROJECT_ID) {
      phoneStatusCache = {
        projectId: FIREBASE_PROJECT_ID,
        phoneProviderEnabled: null,
        authorizedDomains: [],
        checkedAt: now,
        detail: 'Firebase project configuration is incomplete.',
      };
      return phoneStatusCache;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const [projRes, probeRes] = await Promise.all([
        fetch(
          `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
          { method: 'GET', signal: controller.signal }
        ),
        fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
            signal: controller.signal,
          }
        ),
      ]);
      clearTimeout(timeout);

      const projJson = (await projRes.json().catch(() => ({}))) as { authorizedDomains?: string[] };
      const probeJson = (await probeRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const errMsg = (probeJson.error?.message || '').toUpperCase();
      const disabled = errMsg.includes('OPERATION_NOT_ALLOWED');
      const enabled = !disabled && (errMsg.includes('MISSING_PHONE_NUMBER') || errMsg.includes('INVALID_PHONE_NUMBER') || errMsg.includes('CAPTCHA') || probeRes.ok);

      phoneStatusCache = {
        projectId: FIREBASE_PROJECT_ID,
        phoneProviderEnabled: disabled ? false : enabled ? true : null,
        authorizedDomains: Array.isArray(projJson.authorizedDomains) ? projJson.authorizedDomains : [],
        checkedAt: now,
        detail: disabled
          ? `Phone Authentication is currently disabled in Firebase Console for project ${FIREBASE_PROJECT_ID}.`
          : enabled
            ? 'Firebase Phone Authentication provider is enabled.'
            : 'Unable to confirm Phone Auth status.',
      };
      return phoneStatusCache;
    } catch {
      phoneStatusCache = {
        projectId: FIREBASE_PROJECT_ID,
        phoneProviderEnabled: null,
        authorizedDomains: [],
        checkedAt: now,
        detail: 'Could not reach Firebase Auth status endpoint.',
      };
      return phoneStatusCache;
    }
  }

  app.get('/api/auth/phone-status', async (req, res) => {
    const force = req.query.refresh === '1';
    const status = await probeFirebasePhoneAuthStatus(force);
    res.json(status);
  });

  // Cryptographic Firebase Auth ID Token Verification using Google's official public X.509 certs
  let googleCertsCache: { certs: Record<string, string>; expiresAt: number } | null = null;

  async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
    const now = Date.now();
    if (googleCertsCache && googleCertsCache.expiresAt > now) {
      return googleCertsCache.certs;
    }
    const certRes = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
    );
    if (!certRes.ok) {
      throw new Error('Unable to load Firebase Auth verification certificates.');
    }
    const cacheControl = certRes.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) * 1000 : 300_000;
    const certs = (await certRes.json()) as Record<string, string>;
    googleCertsCache = { certs, expiresAt: now + ttlMs };
    return certs;
  }

  function decodeBase64Url(str: string): Buffer {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
    return Buffer.from(padded, 'base64');
  }

  async function verifyAuthorizedAdminRequest(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        res.status(401).json({
          code: 'storage/unauthenticated',
          error: 'Admin sign-in is required to upload or manage homepage videos.',
        });
        return;
      }

      const idToken = authHeader.slice(7).trim();
      const parts = idToken.split('.');
      if (parts.length !== 3) {
        res.status(401).json({
          code: 'storage/unauthenticated',
          error: 'Invalid authentication token. Please sign in again.',
        });
        return;
      }

      const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
        aud?: string;
        iss?: string;
        sub?: string;
        exp?: number;
        iat?: number;
        email?: string;
        email_verified?: boolean;
      };

      if (header.alg !== 'RS256' || !header.kid) {
        res.status(401).json({
          code: 'storage/unauthenticated',
          error: 'Unsupported authentication token signature.',
        });
        return;
      }

      const certs = await getGoogleSecureTokenCerts();
      const certPem = certs[header.kid];
      if (!certPem) {
        res.status(401).json({
          code: 'storage/unauthenticated',
          error: 'Authentication signing key expired. Please refresh and sign in again.',
        });
        return;
      }

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${parts[0]}.${parts[1]}`);
      verifier.end();
      const sigValid = verifier.verify(certPem, decodeBase64Url(parts[2]));
      if (!sigValid) {
        res.status(401).json({
          code: 'storage/unauthenticated',
          error: 'Authentication signature verification failed.',
        });
        return;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
      if (
        !FIREBASE_PROJECT_ID ||
        payload.aud !== FIREBASE_PROJECT_ID ||
        payload.iss !== expectedIssuer ||
        !payload.sub ||
        typeof payload.exp !== 'number' ||
        payload.exp <= nowSec ||
        typeof payload.iat !== 'number' ||
        payload.iat > nowSec + 300
      ) {
        res.status(401).json({
          code: 'storage/unauthenticated',
          error: 'Admin session has expired. Please sign in again.',
        });
        return;
      }

      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
      if (!payload.email_verified || !AUTHORIZED_ADMIN_EMAILS.has(email)) {
        res.status(403).json({
          code: 'storage/unauthorized',
          error: 'Only authorized Riddhi Siddhi Yatra Club administrators can upload or delete homepage videos.',
        });
        return;
      }

      next();
    } catch {
      res.status(401).json({
        code: 'storage/unauthenticated',
        error: 'Unable to verify admin authentication. Please sign in again.',
      });
    }
  }

  // Confined server video directory (strict path.resolve + path.sep boundary check)
  const VIDEO_UPLOAD_DIR = path.resolve(__dirname, 'uploads', 'videos');
  const VIDEO_TMP_DIR = path.resolve(VIDEO_UPLOAD_DIR, '.tmp');
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });

  function resolveConfinedFile(baseDir: string, fileName: string): string | null {
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(fileName)) return null;
    const resolved = path.resolve(baseDir, fileName);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    return resolved;
  }

  function isValidVideoMagicBytes(bytes: Buffer, mimeType: string): boolean {
    const asciiHead = bytes.toString('utf8', 0, Math.min(bytes.length, 32)).trimStart().toLowerCase();
    if (
      (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) ||
      (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) ||
      asciiHead.startsWith('#!') ||
      asciiHead.startsWith('<html') ||
      asciiHead.startsWith('<!doctype') ||
      asciiHead.startsWith('<script') ||
      asciiHead.startsWith('<svg') ||
      asciiHead.startsWith('<?php')
    ) {
      return false;
    }
    if (mimeType === 'video/mp4') {
      return bytes.length >= 8 && bytes.toString('ascii', 4, 8) === 'ftyp';
    }
    if (mimeType === 'video/webm') {
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3
      );
    }
    return false;
  }

  interface VideoUploadSession {
    sessionId: string;
    tmpPath: string;
    finalName: string;
    mimeType: 'video/mp4' | 'video/webm';
    totalBytes: number;
    receivedBytes: number;
    expiresAt: number;
  }

  const videoUploadSessions = new Map<string, VideoUploadSession>();
  const videoSessionCleanup = setInterval(() => {
    const now = Date.now();
    for (const [id, session] of videoUploadSessions.entries()) {
      if (session.expiresAt <= now) {
        videoUploadSessions.delete(id);
        fs.promises.unlink(session.tmpPath).catch(() => {});
      }
    }
  }, 5 * 60 * 1000);
  videoSessionCleanup.unref();

  const videoUploadRateLimit = createRateLimiter(15 * 60 * 1000, 120);

  // 1. Initialize resumable chunked admin video upload (max 20 MB, MP4/WEBM only)
  app.post('/api/admin/videos/upload/init', videoUploadRateLimit, verifyAuthorizedAdminRequest, async (req, res) => {
    try {
      const body = req.body;
      const fileName = isSafeString(body?.fileName, 180) ? body.fileName.trim() : '';
      const mimeType = isSafeString(body?.mimeType, 40) ? body.mimeType.trim().toLowerCase() : '';
      const sizeBytes = typeof body?.sizeBytes === 'number' && Number.isInteger(body.sizeBytes) ? body.sizeBytes : -1;
      const headerBase64 = isSafeString(body?.headerBase64, 256) ? body.headerBase64.trim() : '';

      if (!fileName) {
        res.status(400).json({ code: 'invalid-file', error: 'Video file name is required.' });
        return;
      }
      if (mimeType !== 'video/mp4' && mimeType !== 'video/webm') {
        res.status(400).json({
          code: 'invalid-file-type',
          error: 'Unsupported video format. Please select a valid MP4 or WEBM video file.',
        });
        return;
      }
      if (sizeBytes <= 0) {
        res.status(400).json({ code: 'invalid-file', error: 'Selected video file is empty.' });
        return;
      }
      if (sizeBytes > MAX_FILE_UPLOAD_BYTES) {
        res.status(413).json({
          code: 'file-size-exceeded',
          error: 'Maximum file size allowed: 20 MB per file.',
        });
        return;
      }
      if (!headerBase64 || !isValidVideoMagicBytes(Buffer.from(headerBase64, 'base64'), mimeType)) {
        res.status(400).json({
          code: 'invalid-file-type',
          error: 'File content does not match a valid MP4 or WEBM video signature.',
        });
        return;
      }

      const ext = mimeType === 'video/webm' ? '.webm' : '.mp4';
      const safeStem = fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 56) || 'hero_video';
      const sessionId = `vs_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const finalName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeStem}${ext}`;
      const tmpPath = resolveConfinedFile(VIDEO_TMP_DIR, `${sessionId}.part`);
      if (!tmpPath || !resolveConfinedFile(VIDEO_UPLOAD_DIR, finalName)) {
        res.status(400).json({ code: 'invalid-file', error: 'Invalid video file name.' });
        return;
      }

      await fs.promises.writeFile(tmpPath, Buffer.alloc(0));
      videoUploadSessions.set(sessionId, {
        sessionId,
        tmpPath,
        finalName,
        mimeType,
        totalBytes: sizeBytes,
        receivedBytes: 0,
        expiresAt: Date.now() + 30 * 60 * 1000,
      });

      res.json({ sessionId, maxChunkBytes: 1024 * 1024, totalBytes: sizeBytes });
    } catch {
      res.status(500).json({ code: 'storage/unknown', error: 'Unable to initialize video upload.' });
    }
  });

  // 2. Append binary chunk (supports pause/resume/cancel cleanly)
  app.put(
    '/api/admin/videos/upload/:sessionId/chunk',
    verifyAuthorizedAdminRequest,
    express.raw({ type: 'application/octet-stream', limit: '2mb' }),
    async (req, res) => {
      try {
        const sessionId = req.params.sessionId;
        const session = videoUploadSessions.get(sessionId);
        if (!session) {
          res.status(404).json({ code: 'storage/canceled', error: 'Upload session not found or canceled.' });
          return;
        }
        const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (chunk.length === 0) {
          res.status(400).json({ code: 'invalid-chunk', error: 'Empty upload chunk received.' });
          return;
        }
        const offsetHeader = Number(req.headers['x-upload-offset']);
        if (Number.isFinite(offsetHeader) && offsetHeader !== session.receivedBytes) {
          res.status(409).json({
            code: 'offset-mismatch',
            expectedOffset: session.receivedBytes,
            error: 'Upload chunk offset mismatch. Please retry.',
          });
          return;
        }
        if (session.receivedBytes + chunk.length > session.totalBytes || session.receivedBytes + chunk.length > MAX_FILE_UPLOAD_BYTES) {
          res.status(413).json({
            code: 'file-size-exceeded',
            error: 'Maximum file size allowed: 20 MB per file.',
          });
          return;
        }

        await fs.promises.appendFile(session.tmpPath, chunk);
        session.receivedBytes += chunk.length;
        session.expiresAt = Date.now() + 30 * 60 * 1000;

        res.json({
          sessionId,
          receivedBytes: session.receivedBytes,
          totalBytes: session.totalBytes,
        });
      } catch {
        res.status(500).json({ code: 'storage/unknown', error: 'Failed to store video upload chunk.' });
      }
    }
  );

  // 3. Finalize upload: verify size & magic bytes on disk and publish to streaming folder
  app.post('/api/admin/videos/upload/:sessionId/complete', verifyAuthorizedAdminRequest, async (req, res) => {
    const sessionId = req.params.sessionId;
    const session = videoUploadSessions.get(sessionId);
    if (!session) {
      res.status(404).json({ code: 'storage/canceled', error: 'Upload session not found or already completed.' });
      return;
    }

    try {
      const stat = await fs.promises.stat(session.tmpPath);
      if (stat.size !== session.totalBytes || stat.size > MAX_FILE_UPLOAD_BYTES) {
        videoUploadSessions.delete(sessionId);
        await fs.promises.unlink(session.tmpPath).catch(() => {});
        res.status(400).json({
          code: 'storage/server-file-wrong-size',
          error: 'Uploaded video size did not match expected file size. Please retry.',
        });
        return;
      }

      const fd = await fs.promises.open(session.tmpPath, 'r');
      const headBuf = Buffer.alloc(32);
      await fd.read(headBuf, 0, 32, 0);
      await fd.close();

      if (!isValidVideoMagicBytes(headBuf, session.mimeType)) {
        videoUploadSessions.delete(sessionId);
        await fs.promises.unlink(session.tmpPath).catch(() => {});
        res.status(400).json({
          code: 'invalid-file-type',
          error: 'Uploaded file failed video signature verification.',
        });
        return;
      }

      const finalPath = resolveConfinedFile(VIDEO_UPLOAD_DIR, session.finalName);
      if (!finalPath) {
        throw new Error('Invalid destination path');
      }

      await fs.promises.rename(session.tmpPath, finalPath);
      videoUploadSessions.delete(sessionId);

      res.json({
        downloadUrl: `/api/media/videos/${encodeURIComponent(session.finalName)}`,
        storagePath: `server-videos/${session.finalName}`,
        mimeType: session.mimeType,
        sizeBytes: stat.size,
      });
    } catch {
      videoUploadSessions.delete(sessionId);
      await fs.promises.unlink(session.tmpPath).catch(() => {});
      res.status(500).json({ code: 'storage/unknown', error: 'Failed to finalize uploaded video.' });
    }
  });

  // 4. Cancel in-progress upload and delete temp file immediately
  app.delete('/api/admin/videos/upload/:sessionId', verifyAuthorizedAdminRequest, async (req, res) => {
    const session = videoUploadSessions.get(req.params.sessionId);
    if (session) {
      videoUploadSessions.delete(req.params.sessionId);
      await fs.promises.unlink(session.tmpPath).catch(() => {});
    }
    res.json({ canceled: true });
  });

  // 5. Admin-only delete for uploaded server video
  app.delete('/api/admin/videos/:fileName', verifyAuthorizedAdminRequest, async (req, res) => {
    const targetPath = resolveConfinedFile(VIDEO_UPLOAD_DIR, req.params.fileName);
    if (!targetPath) {
      res.status(400).json({ error: 'Invalid video file name.' });
      return;
    }
    await fs.promises.unlink(targetPath).catch(() => {});
    res.json({ deleted: true });
  });

  // 6. Public HTTP Byte-Range video streaming endpoint for homepage looping playback & admin previews
  app.get('/api/media/videos/:fileName', async (req, res) => {
    const targetPath = resolveConfinedFile(VIDEO_UPLOAD_DIR, req.params.fileName);
    if (!targetPath) {
      res.status(400).json({ error: 'Invalid video identifier.' });
      return;
    }
    try {
      const stat = await fs.promises.stat(targetPath);
      const totalSize = stat.size;
      const contentType = req.params.fileName.toLowerCase().endsWith('.webm')
        ? 'video/webm'
        : 'video/mp4';

      const rangeHeader = req.headers.range;
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      res.setHeader('Content-Type', contentType);

      if (rangeHeader && rangeHeader.startsWith('bytes=')) {
        const [startStr, endStr] = rangeHeader.replace(/^bytes=/, '').split('-');
        const start = Math.max(0, parseInt(startStr, 10) || 0);
        const end = endStr ? Math.min(totalSize - 1, parseInt(endStr, 10)) : totalSize - 1;
        if (start >= totalSize || end < start) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }
        const chunkSize = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(chunkSize));
        fs.createReadStream(targetPath, { start, end }).pipe(res);
      } else {
        res.status(200);
        res.setHeader('Content-Length', String(totalSize));
        fs.createReadStream(targetPath).pipe(res);
      }
    } catch {
      res.status(404).json({ error: 'Requested video was not found.' });
    }
  });

  // Catch-all JSON 404 for unknown /api/* paths so API clients never receive HTML pages
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Requested API endpoint was not found.' });
  });

  // Global JSON error handler for /api/* (e.g., malformed JSON or oversized body) — logs non-PII metadata only
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    const errObj = err as { status?: number; statusCode?: number; type?: string; code?: string };
    const status =
      typeof errObj?.status === 'number'
        ? errObj.status
        : typeof errObj?.statusCode === 'number'
          ? errObj.statusCode
          : 500;
    const safeType = typeof errObj?.type === 'string' ? errObj.type : typeof errObj?.code === 'string' ? errObj.code : 'internal_error';
    console.error(`[API Error] ${req.method} ${req.path} -> ${status} (${safeType})`);

    if (safeType === 'entity.too.large' || status === 413) {
      res.status(413).json({ error: 'Request payload is too large. Please upload smaller files or fewer items.' });
      return;
    }
    if (safeType === 'entity.parse.failed' || status === 400) {
      res.status(400).json({ error: 'Invalid request format. Please refresh the page and try again.' });
      return;
    }
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: 'Unable to process your request right now. Please try again.',
    });
  });

  // Serve optimized local WebP images with immutable caching & automatic .jpg -> .webp upgrade for legacy Firestore docs
  app.get('/src/assets/images/:fileName', (req, res, next) => {
    const rawName = String(req.params.fileName || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      res.status(400).end();
      return;
    }
    const baseDirs = isProduction
      ? [path.resolve(__dirname, 'dist', 'src', 'assets', 'images'), path.resolve(__dirname, 'src', 'assets', 'images')]
      : [path.resolve(__dirname, 'src', 'assets', 'images')];
    const webpCandidate = rawName.endsWith('.jpg') ? `${rawName.slice(0, -4)}.webp` : rawName;

    for (const dir of baseDirs) {
      const target = path.resolve(dir, webpCandidate);
      if (target.startsWith(`${dir}${path.sep}`) && fs.existsSync(target)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        if (target.endsWith('.webp')) {
          res.setHeader('Content-Type', 'image/webp');
        }
        res.sendFile(target);
        return;
      }
    }
    next();
  });

  // Mount Vite in dev or serve built assets in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Riddhi Siddhi Yatra Club server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
