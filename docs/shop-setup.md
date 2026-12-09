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

## Physical products and shipping (migration 0059)

Run `supabase/migrations/0059_shop_physical.sql` in the SQL editor **after** 0058. It adds:

- a product **type** (Digital / Physical); physical products have a packed shipping weight,
  optional stock (empty = unlimited / print on demand) and a customs description;
- a cart (kept in the browser) and `/shop/checkout` with the delivery address and courier choice;
- shipping zones and courier prices, edited at Admin → Shop → **Shipping zones and courier prices**;
- tracking: Admin → Shop → open an order → enter the courier and resi → the buyer gets an email.

### Setting the courier prices

The migration creates five zones (Indonesia, Southeast Asia, East Asia and Oceania,
North America and Europe, Rest of the world) with J&T Express, Paxel and Pos Indonesia for
Indonesia and Pos Indonesia (international) abroad. **Every option starts switched off at $0**,
so physical checkout stays closed until you:

1. Look up each courier's tariff from your city (cek ongkir on the courier's site).
2. Convert to USD and enter it as *first weight + price* and *each extra step + price*.
   Example: J&T, first 1000 g = $1.50, each extra 1000 g = $1.00. A 2.3 kg parcel then costs
   $1.50 + 2 × $1.00 = $3.50 (a part of a step counts as a whole step, like the couriers do).
3. Tick **On** and save. Use *Max weight* for options that don't take heavy parcels (Paxel).

The price examples next to each option (250 g, 1 kg, 2.5 kg) show what a buyer would pay.

### How the order is priced

- The browser sends only product ids, quantities, the country, the chosen option and the
  address. `create_shop_cart_order` prices the items from the catalog and the shipping from
  the table (`shop_shipping_quote`), checks the option belongs to the buyer's zone and fits
  the weight, and refuses a physical order without name, phone, street and city.
- Starting a new cart cancels that buyer's older unpaid carts, so only the latest can be paid.
- Stock is checked when the cart is ordered, again right before PayPal captures (with the
  product rows locked), and taken when the order becomes paid. Two buyers can't both get the
  last print: the second capture is refused before money moves.
- Overseas buyers are told at checkout that import duty may be charged on arrival.

### Limits worth knowing

- Checkout is in USD through PayPal (still the sandbox until the live switch). Indonesian
  buyers who'd rather pay in rupiah (QRIS, bank transfer) need a local gateway like Midtrans
  or Xendit, which is a separate step.
- Courier prices are a table you maintain, not a live courier API. That's simpler and has no
  monthly fee; a live rate API (e.g. RajaOngkir / Biteship) can be added later if you want
  exact per-postcode prices.
