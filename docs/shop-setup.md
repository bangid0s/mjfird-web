# Shop (phase 1: digital products)

Sell digital books, comics and art packs at `/shop`. Buyers pay with the existing
PayPal sandbox checkout and download from **Account → Purchases**. Files are never public.

## Turn it on

1. In the Supabase SQL editor, run `supabase/migrations/0058_shop_digital.sql`.
   It creates the shop tables, the private `shop-files` bucket and its policies.
2. Check the upload size limit: Supabase → Storage → Settings → "Upload file size limit".
   The free plan caps a single file at 50 MB; raise it on Pro if your comic PDFs are bigger.
3. Admin → **Shop** → New product. Save it, upload the files, set it to Published.
4. Add a "Shop" link to the menu under Admin → Site settings if you want it in the nav.

PayPal checkout uses the same environment variables as commissions (see `paypal-sandbox.md`).
Without them, product pages show "Checkout opens soon".

## How a file is protected

- The bucket is private. Its storage policy lets an object be read only by the admin
  or by a signed-in user holding a **paid** order for that product (`owns_shop_object`).
- File names and sizes (`shop_product_files`) are hidden by RLS from anyone who has not paid.
- The Download button goes to `/account/purchases/download/<file id>`, which checks the
  session again and redirects to a storage link that expires after 60 seconds. A copied
  link stops working almost at once, and the button only works while signed in.
- Every download is logged in `shop_downloads`; the admin Shop page shows a count per buyer.
- Marking an order refunded locks the downloads again (refund the money in PayPal first).

What this cannot stop: a buyer who has downloaded the file can still share the file itself.
That is true of every digital shop. Stamping the buyer's email into each PDF is a possible
later step.

## Prices and orders

- The buyer never sends a price. `create_shop_order` prices the order from the catalog.
- Capture rules match commissions: an order is paid only when PayPal's amount, currency
  and payee all match. Anything else is held for review, and the files stay locked.
- Shop invoices are `MJFS-5001` and up, so they never collide with commission invoices (`MJF-…`).
- One PayPal webhook serves both; it routes shop orders by their `shop_paypal_checkouts` row.
