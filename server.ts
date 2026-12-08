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

  app.use(express.json({ limit: '512kb' }));

  const bookingRateLimit = createRateLimiter(15 * 60 * 1000, 25);
  const lookupRateLimit = createRateLimiter(15 * 60 * 1000, 30);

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

      const totalGuests = adults + children;
      let subtotal = 0;
      if (pricingUnit === 'per_person') {
        subtotal = Math.round(unitPrice * totalGuests);
      } else if (pricingUnit === 'per_day') {
        subtotal = Math.round(unitPrice * rentalDays * Math.max(1, adults));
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

  // Rate-limited lookup key hashing for "Track My Booking"
  app.post('/api/lookup/hash', lookupRateLimit, (req, res) => {
    const bookingId = isSafeString(req.body?.bookingId, 32) ? req.body.bookingId.trim().toUpperCase() : '';
    const mobile = normalizeMobile(req.body?.mobile);

    if (!/^RSSC-[0-9]{4}-[A-Z0-9]{5,10}$/.test(bookingId)) {
      res.status(400).json({ error: 'Invalid Booking ID format. Example: RSSC-2026-AB12CD' });
      return;
    }
    if (!/^[0-9]{10,15}$/.test(mobile)) {
      res.status(400).json({ error: 'Please enter the 10-digit registered mobile number.' });
      return;
    }

    const lookupKey = computeLookupKey(bookingId, mobile);
    res.json({ bookingId, lookupKey });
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
    app.use(express.static(distDir));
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
