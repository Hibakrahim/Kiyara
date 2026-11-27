# KIYARA JEWELS

Minimal fine-jewellery e-commerce site. Node.js + Express + MongoDB + EJS,
built to this week's scope (see below) following the same MVC layout as
the Velora reference project you shared (domain-nested models/services,
merged route/controller files per domain, flattened views).

## 1. Setup

```bash
npm install
cp .env.example .env
```

Edit `.env`:
- `MONGO_URI` — your local or Atlas MongoDB connection string.
- `USER_SESSION_SECRET` / `ADMIN_SESSION_SECRET` — any two different long
  random strings.
- `EMAIL_USER` / `EMAIL_PASS` — a Gmail address + an **App Password**
  (not your normal Gmail password). Generate one at
  https://myaccount.google.com/apppasswords. Without this, OTP emails
  will fail to send (the app will still show the "check your email"
  screen, but no real email arrives).
- `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` —
  from the Cloudinary dashboard. Product images and profile photos are
  stored there; nothing is written to this server's disk.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` —
  from the Google Cloud Console. Set the callback URL there to
  `http://localhost:3000/auth/google/callback` for local dev.

## 2. Create the first admin account

```bash
node scripts/createAdmin.js --email admin@kiyara.com --password Admin@123 --firstName Admin --lastName User
```

Running this again with the same `--email` re-promotes that user to
ADMIN and resets the password — it's safe to re-run.

## 3. Run

```bash
npm run dev      # nodemon
# or
npm start        # plain node
```

Visit `http://localhost:3000`. Admin login is at
`http://localhost:3000/admin/login`.

## What's built this round

**Admin side**
- Admin sign-in (separate session/cookie from the user side — you can be
  logged in as both a user and an admin in the same browser at once)
- User management: block/unblock (with a confirmation modal), search by
  name/email/phone (debounced, with a clear button), pagination, sorted
  newest-first by default

**User side**
- Static home page
- Signup with validation, referral code (optional), Terms checkbox that
  gates the submit button
- Signup verified by a 4-digit OTP emailed via Gmail SMTP, with a 60s
  countdown and Resend
- Google Sign-In (`prompt=select_account` forces the account picker every
  time instead of silently reusing the browser's last Google session)
- Forgot / reset password, OTP-verified
- Profile page (view), Edit Profile (separate page) with phone/DOB and a
  client-side circular photo cropper (drag to reposition, zoom slider)
  before upload
- Account Settings: view personal details, change password, change email
  (OTP sent to the *new* address before it's applied), delete account
  (with confirmation)
- Address management: add / edit / delete / set default, styled to match
  the addresses screens you sent

**Structure**
- `config/` — DB, two separate session configs (user vs admin cookie),
  Passport (Google), Nodemailer
- `models/user/` — User (with `dob`, `referralId`/`referredBy`), OTP,
  Address
- `services/user/`, `services/admin/` — business logic
- `controllers/user/`, `controllers/admin/` — request handling only
- `routes/user/`, `routes/admin/` — one merged route file per domain
- `middlewares/` — auth (separate `userAuth`/`adminAuth`), avatar upload
- `helpers/validation.js`, `utils/` — OTP generation, OTP email
- `scripts/createAdmin.js` — idempotent first-admin creation
- `views/` — flattened per domain (`views/user/*.ejs`,
  `views/admin/*.ejs`), shared partials in `views/partials/`

`app.js` is the sole entry point (`node app.js` / `npx nodemon app.js`).

## Notes / things to double-check on your end

- I wrote this from a fresh container in this session (the platform
  resets file storage between sessions), rebuilding from the Figma
  screenshots + the updated Velora reference zip + everything logged in
  memory — I have **not** been able to run `npm install` or boot the
  server myself here (no network access in this environment), so please
  run it locally and let me know what breaks. I syntax-checked every
  `.js` file and balanced every EJS tag, but that's not the same as a
  live run against a real Mongo instance.
- Address phone validation currently expects a plain 10-digit number
  (matching the Figma `+91` prefix pattern shown as separate from the
  field) — tell me if you want the `+91` baked into the stored value
  instead.
- Order Count / Total Spend columns and the `Order Count`/wishlist/wallet
  pages are deliberately left as disabled placeholders in the sidebar,
  per this week's scope.

## Catalog, listing, product details and cart (latest update)

**Admin** (`/admin/categories`, `/admin/products`)
- Categories: add / edit / soft delete / list-unlist, backend search with a clear (x)
  button, backend pagination, always sorted newest first (descending).
- Products: add / edit / soft delete / list-unlist, minimum 3 images (max 6), every
  image is cropped (1:1) and resized to 800x800 in the browser (Cropper.js from cdnjs)
  before upload. Search, category filter and pagination are backend-driven.

**Storefront**
- `/products` - search (name, brand, description, category name), category, price
  range, brand, sort (price low-high / high-low, A-Z, Z-A) and pagination all combine
  in one query. Blocked/unlisted/deleted products and products of unlisted/deleted
  categories never appear.
- `/products/:id` - zoomable gallery, breadcrumbs, rating + reviews, price with
  discount, available coupons, stock info, highlights, related products. If the
  product is blocked/unlisted/deleted (on load, refresh, add to bag or wishlist) the
  customer is redirected to `/products?notice=unavailable`.
- `/cart` - add, remove, +/- quantity with stock validation, max
  `MAX_QTY_PER_PRODUCT` (config/constants.js, default 5), adding an item already in the
  bag increases its quantity, adding to the bag removes it from the wishlist, unavailable /
  out-of-stock lines are disabled and `/checkout` is refused server-side until they are removed.
- `/wishlist` - minimal list needed for the "remove from wishlist on add to bag" rule.

Optional sample data for the offers box: `npm run seed-coupons`.
Business limits (max quantity, image counts, page sizes) live in `config/constants.js`.

## Update: restore, redirect-after-POST, HTTP methods, OTP timer, email password check

- **Deleted items (admin):** Categories and Products pages have an *Active / Deleted* dropdown. The Deleted view lists
  soft-deleted rows (newest deletion first, search + pagination work) with a **Restore** button. A category cannot be restored
  if an active category with the same name exists; a product cannot be restored while its category is deleted.
- **Add-image button:** disabled (greyed, with a tooltip) once a product has 6 images.
- **"Confirm form resubmission":** failed form posts no longer render a page. They redirect back to the form page
  (Post/Redirect/Get) with the errors carried in the session (`utils/flash.js`).
- **Change email:** the current password is verified before any OTP is generated. The OTP step now lives at
  `GET /profile/change-email/verify`.
- **OTP resend timer:** tracked on the server (`utils/otpTimer.js`), so wrong codes and reloads do not restart it.
- **Middlewares:** everything that was inline in `app.js` / `routes` now lives in `middlewares/`
  (`sessionRouter`, `authLocals`, `noCache`, `methodOverride`, `avatarUpload`).
- **HTTP methods:** logout is `POST`; updates use `PUT`/`PATCH`; removals use `DELETE`. Plain HTML forms send
  `POST /url?_method=PUT|PATCH|DELETE`, which `middlewares/methodOverride.js` turns into the real verb.

| Action | Method + URL |
| --- | --- |
| Logout (user / admin) | `POST /logout`, `POST /admin/logout` |
| Edit profile / change password / reset password | `PUT /profile/edit`, `PATCH /profile/change-password`, `PATCH /reset-password` |
| Delete account | `DELETE /profile` |
| Addresses | `POST /addresses`, `PUT /addresses/:id`, `DELETE /addresses/:id`, `PATCH /addresses/:id/default` |
| Cart | `POST /cart/items`, `PATCH /cart/items/:productId`, `DELETE /cart/items/:productId` |
| Wishlist | `POST /wishlist`, `DELETE /wishlist/:productId` |
| Review | `PUT /products/:id/reviews` |
| Admin users | `PATCH /admin/users/:id/status` |
| Admin categories | `POST /admin/categories`, `PUT/DELETE /admin/categories/:id`, `PATCH .../:id/listing`, `PATCH .../:id/restore` |
| Admin products | `POST /admin/products`, `PUT/DELETE /admin/products/:id`, `PATCH .../:id/listing`, `PATCH .../:id/restore` |

## Update: checkout, orders, invoice, admin orders and inventory

**Customer**
- `GET /checkout` - address list (default pre-selected, add / edit / set default and return to checkout), items with
  image / quantity / item total, price details (discount, optional tax, shipping, total), Cash on Delivery.
  `POST /orders` places the order, then redirects to `GET /orders/:orderId/success`.
- `GET /orders` (search by order ID or product name, pagination), `GET /orders/:orderId` (details),
  `PATCH /orders/:orderId/cancel`, `PATCH /orders/:orderId/items/:itemId/cancel` (reason optional, stock goes back),
  `POST /orders/:orderId/return` (only when delivered, reason required), `GET /orders/:orderId/invoice` (PDF).
- Order IDs are sequential and unique (`KIY-000001`), generated from an atomic counter.
- Stock is reserved atomically when the order is placed (two customers can't buy the last unit) and restored on
  cancellation. Cancelling an item recalculates the totals; cancelling the last item cancels the order.
- Cancel is allowed while the order is Pending or Shipped.

**Admin**
- `/admin/orders` - newest first, search (order ID / name / email / phone), status filter, sort, clear filters, pagination.
  `/admin/orders/:orderId` shows customer, address, items and lets the admin move the status forward
  (Pending -> Shipped -> Out for delivery -> Delivered) or cancel (stock restored). Delivered marks Cash on Delivery as paid.
- `/admin/inventory` - stock overview (total units, low, out of stock), search, stock-level filter, sort, pagination,
  and set an exact stock number per product (`PATCH /admin/inventory/:productId`).

**Settings** (`config/constants.js`): `TAX_RATE_PERCENT` (0 hides tax), `FREE_SHIPPING_THRESHOLD`, `SHIPPING_CHARGE`,
`ORDERS_PAGE_SIZE`, `LOW_STOCK_THRESHOLD`. The invoice PDF is generated by `utils/pdfInvoice.js` - no extra npm package.


## Latest round: Cloudinary, pin codes, quantity-level cancel/return, availability

**After pulling this update, run once:**

```bash
npm install                  # adds the cloudinary package
npm run migrate-images       # moves existing /uploads images to Cloudinary (add --dry-run to preview)
npm run migrate-orders       # upgrades old orders to the per-quantity model
```

1. **Cloudinary** - `middlewares/productUpload.js` / `avatarUpload.js` keep files in memory
   and stream them to Cloudinary (`utils/cloudinary.js`). The database stores the Cloudinary
   URL. Replaced / removed / failed uploads are deleted from Cloudinary again. Google profile
   photos are never touched.
2. **Pin code validation** - `helpers/pinCode.js`: 6 digits, no leading 0, no dummy values
   (000000, 123456...), and for India the first two digits must match the state
   (682001 is rejected for Tamil Nadu). Used by the address form (client + server), the
   address model, checkout (invalid saved addresses are flagged and can't be selected) and
   order placement.
3. **Quantity-level cancel / return** - each order item keeps `quantity` (ordered),
   `cancelledQty`, `cancellations[]` and `returns[]`. Customers pick how many units to cancel
   (before out-for-delivery) or return (after delivery). Rules live in `helpers/orderItems.js`.
4. **Admin return approval** - Admin > Orders > order detail > "Return requests": Approve
   (units go back to stock, refund = price + tax of those units) or Reject (reason required,
   final). The orders list has a "Return requested" filter.
5. **Quantity / stock validation at every stage** - product page (room left after what is
   in the bag), add to bag, +/-, bag status (unavailable / out of stock / low stock / over
   limit), checkout, order placement (atomic stock reservation), cancel, return approval
   (stock restored exactly once, optimistic locking), admin stock edits.
6. **Unavailable / blocked indication** - bag rows and wishlist cards stay visible, greyed
   out with a "Blocked / Unavailable" badge and message; Add / Move to bag is disabled.
7. **Blocked while viewing** - the product page polls
   `GET /products/:id/availability` (every 10s and on tab focus). If the product is blocked
   the customer stays on the page and sees a banner; reloading a blocked product's URL also
   shows the unavailable page instead of redirecting.

---

## Payments, offers, coupons, wallet and reports

**No new npm packages.** Razorpay and PayPal are called over their REST APIs, PDF and Excel files are generated by `utils/`, and the dashboard chart loads Chart.js from a CDN. Add the keys from `.env.example` to your `.env` (a gateway without keys is shown as "not available" at checkout).

| Area | Where |
|---|---|
| Razorpay popup, PayPal redirect, wallet, COD | `services/user/gatewayService.js`, `paymentService.js`, `controllers/user/paymentController.js`, `public/js/payment.js` |
| Success / failure pages, retry | `views/user/order-success.ejs`, `views/user/payment-failed.ejs` |
| Coupons (apply / remove at checkout, one at a time, breakdown) | `services/user/couponService.js`, `checkoutService.js`, `views/user/checkout.ejs` |
| Wallet + referral (code and invite link) | `services/user/walletService.js`, `controllers/user/walletController.js`, `/wallet` |
| Offers (product, category, referral) | `services/admin/offerService.js`, `/admin/offers` |
| Coupons admin | `/admin/coupons` |
| Sales report + PDF / Excel | `services/admin/reportService.js`, `utils/reportExport.js`, `utils/xlsx.js`, `/admin/sales-report` |
| Dashboard (chart + top 10 products / categories / brands) | `/admin/dashboard` (user management moved to `/admin/users`) |

How the rules work:

* **Largest discount wins.** A product sells at the biggest of: the discount typed in its form, its active product offer, its active category offer. Offers are re-applied after every change and every 5 minutes, so start / end dates take effect on their own.
* **Failed online payment.** The order is kept, its stock goes back on sale, and the customer can retry (any method) from the failure page or the order. Payments abandoned for 30 minutes are failed automatically.
* **Refunds.** Cancelling a paid (online / wallet) order refunds the wallet immediately. A return refunds the wallet only when the admin approves it. Both use a unique transaction key, so a refund can never be credited twice. The refund is what was actually paid for those units: price after offers, minus its share of the coupon, plus tax.
* **Currency.** The shop displays `$`. Razorpay charges in `RAZORPAY_CURRENCY` (default INR) and PayPal in `PAYPAL_CURRENCY` (default USD) - the amount is the same number, so set both to the currency your prices are in.
