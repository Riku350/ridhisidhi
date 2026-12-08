# Security Specification — Riddhi Siddhi Yatra Club

## 1. Data Invariants

1. **Strict Admin Allowlist (Verified Email Only)**: Only verified Google accounts with email `godrikuop@gmail.com` or `riddhisiddhiyatraclub@gmail.com` (`request.auth.token.email_verified == true`) have administrative access. No other email or unverified token can read private collections or mutate catalog, settings, offers, gallery, bookings, or payments.
2. **Zero-Login Customer Booking Isolation**: Unauthenticated customers may submit bookings (`create` only on `/bookings/{bookingId}`, `/bookings/{bookingId}/participants/{participantId}`, `/payments/{paymentId}`, `/private_documents/{docId}`, `/booking_lookups/{lookupKey}`, and initial `/booking_status_logs/{logId}`), but can NEVER read, list, update, or delete `/bookings`, `/participants`, `/payments`, `/private_documents`, or `/booking_status_logs`.
3. **Immutable Initial Payment & Booking State**: On customer booking creation, `paymentStatus` MUST equal `'Payment Verification Pending'` and `bookingStatus` MUST equal `'Payment Verification Pending'` (or `'Booking Submitted'`). Customers can never forge `'Payment Verified'` or `'Booking Confirmed'`.
4. **Atomic Booking + Lookup Integrity**: Creating a booking requires atomic co-creation of `/booking_lookups/{lookupKey}` (`existsAfter`) and creating participants/payments/private_documents requires the parent `/bookings/{bookingId}` to exist (`existsAfter`).
5. **PII-Isolated Tracking (`booking_lookups`)**: `allow list: if false` on `/booking_lookups`. Only `get` by exact 64-character lowercase hex SHA-256 `lookupKey` is permitted, and the lookup document contains zero identity document numbers, files, email addresses, or phone numbers.
6. **Temporal Integrity**: All `createdAt` fields on `create` and `updatedAt` fields on `create`/`update` must strictly equal `request.time`.
7. **Strict Schema & Volumetric Bounds**: Every document enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, path ID regex validation (`isValidId`), string `.size()` bounds, and array `.size()` limits.
8. **Terminal State Protection**: Once a booking reaches `'Service Completed'`, `'Booking Rejected'`, or `'Booking Cancelled'`, non-admin writes are impossible and even admin transitions are audited via `booking_status_logs`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthorized Admin Read on Bookings**: Non-admin user (`attacker@gmail.com`) attempts `get` or `list` on `/bookings`. Expected: `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: Token has `email: "godrikuop@gmail.com"` with `email_verified: false` attempting to read `/bookings` or update `/website_settings/main`. Expected: `PERMISSION_DENIED`.
3. **Forged Verified Payment on Create**: Customer submits `/bookings/RSSC-2026-AAAAA` with `paymentStatus: "Payment Verified"` and `bookingStatus: "Booking Confirmed"`. Expected: `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: Customer submits `/bookings/RSSC-2026-AAAAB` with all valid fields plus extra ghost field `isAdminApproved: true`. Expected: `PERMISSION_DENIED`.
5. **Orphaned Booking Without Lookup Doc**: Customer creates `/bookings/RSSC-2026-AAAAC` outside a batch without creating `/booking_lookups/{lookupKey}`. Expected: `PERMISSION_DENIED`.
6. **PII Scraping on Private Documents**: Public or non-admin authenticated user tries to `get` or `list` `/private_documents/{docId}` containing customer Aadhaar/Licence. Expected: `PERMISSION_DENIED`.
7. **Booking Lookup Enumeration**: Public user attempts `list` query on `/booking_lookups`. Expected: `PERMISSION_DENIED`.
8. **Client-Forged Timestamp**: Customer submits booking with `createdAt: Timestamp.fromDate(new Date('2020-01-01'))` instead of `serverTimestamp()`. Expected: `PERMISSION_DENIED`.
9. **ID Poisoning Attack**: Attacker tries to create `/bookings/` with a 300-character ID containing invalid symbols (`../../etc/passwd`). Expected: `PERMISSION_DENIED`.
10. **Non-Admin Price Tampering**: Unauthenticated or non-admin user tries to update `/services/river-rafting` or `/packages/pkg-1` to set `price: 1`. Expected: `PERMISSION_DENIED`.
11. **Customer Self-Approval Update**: Customer tries to `update` `/bookings/RSSC-2026-AAAAA` to change `bookingStatus` to `"Booking Confirmed"`. Expected: `PERMISSION_DENIED`.
12. **Disallowed MIME Upload in Private Documents**: Attacker attempts to create `/private_documents/doc-bad` with `mimeType: "text/html"` or `sizeBytes: 50000000`. Expected: `PERMISSION_DENIED`.
