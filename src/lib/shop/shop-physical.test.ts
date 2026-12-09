import assert from "node:assert/strict";
import test from "node:test";
import { captureSandboxOrder } from "@/lib/payments/checkout";
import type { PaypalClient } from "@/lib/payments/paypal-client";
import { startShopCheckout } from "@/lib/shop/checkout";
import { shopPurchaseEmails, shopShippedEmail } from "@/lib/shop/notify";
import { BOOK, BUYER, OTHER, PRINT, PRODUCT, createShopTestDb } from "@/lib/shop/shop-test-db";

const MERCHANT = "OUR-MERCHANT";
const ADDRESS = { name: "Ayu", phone: "+62 812 0000 0000", line1: "Jl. Merdeka 1", city: "Bandung", region: "Jawa Barat", postal_code: "40111" };

/** A PayPal stand-in that captures exactly what each order asked for. */
function paypalStub(prefix = "ORDER") {
  const amounts = new Map<string, string>();
  let orders = 0;
  const client: PaypalClient = {
    merchantId: MERCHANT,
    async createOrder(amount) {
      orders += 1;
      const id = `${prefix}-${orders}`;
      amounts.set(id, amount);
      return { id };
    },
    async captureOrder(orderId) {
      return { outcome: "completed", orderId, captureId: `CAP-${orderId}`, amount: amounts.get(orderId) ?? "0.00", currency: "USD", merchantId: MERCHANT };
    },
    async confirmOrderPayee() {
      return { ok: true, merchantId: MERCHANT };
    },
    async verifyWebhook() {
      return true;
    },
  };
  return { client, amounts };
}

type Db = Awaited<ReturnType<typeof createShopTestDb>>;

function start(db: Db, paypal: PaypalClient, body: unknown, uid = BUYER) {
  return startShopCheckout({ db: db.checkout, paypal, userId: uid, startOrder: db.starter(uid), startCart: db.cartStarter(uid) }, body);
}

async function quote(db: Db, items: unknown, country: string) {
  const result = await db.pg.query<{ method_id: string; name: string; price: string; weight_grams: number }>(
    "select method_id, name, price::text as price, weight_grams from shop_shipping_quote($1::jsonb, $2)",
    [JSON.stringify(items), country],
  );
  return result.rows;
}

async function jntDomestic(db: Db) {
  // Rp-ish tariff in USD: first 1 kg $1.50, then $1.00 per extra kg.
  return db.priceMethod("Indonesia", "jnt", { first: 1000, firstPrice: 1.5, step: 1000, stepPrice: 1 });
}

test("every courier starts switched off, so nothing ships until real prices are set", async () => {
  const db = await createShopTestDb();
  assert.deepEqual(await quote(db, [{ product_id: PRINT, quantity: 1 }], "ID"), []);
  const methods = await db.pg.query<{ name: string; active: boolean; first_price: string }>(
    "select m.name, m.active, m.first_price::text from shop_shipping_methods m join shop_shipping_zones z on z.id = m.zone_id where z.name = 'Indonesia' order by m.sort_order",
  );
  assert.deepEqual(
    methods.rows.map((m) => m.name),
    ["J&T Express", "Paxel", "Pos Indonesia"],
  );
  assert.ok(methods.rows.every((m) => !m.active && Number(m.first_price) === 0));
});

test("shipping is priced from the parcel weight: first weight, then each extra step or part of one", async () => {
  const db = await createShopTestDb();
  await jntDomestic(db);
  // 400 g: within the first kilo.
  assert.deepEqual(
    (await quote(db, [{ product_id: PRINT, quantity: 1 }], "ID")).map((q) => [q.price, q.weight_grams]),
    [["1.50", 400]],
  );
  // 3 × 400 g + 900 g = 2100 g: first kilo + 2 extra steps.
  assert.deepEqual(
    (
      await quote(
        db,
        [
          { product_id: PRINT, quantity: 3 },
          { product_id: BOOK, quantity: 1 },
        ],
        "id",
      )
    ).map((q) => [q.price, q.weight_grams]),
    [["3.50", 2100]],
  );
  // Digital items weigh nothing and get no shipping at all.
  assert.deepEqual(await quote(db, [{ product_id: PRODUCT, quantity: 1 }], "ID"), []);
});

test("overseas buyers get their zone's courier; unlisted countries fall to rest of the world; max weight hides a method", async () => {
  const db = await createShopTestDb();
  await db.priceMethod("Southeast Asia", "pos", { first: 500, firstPrice: 8, step: 500, stepPrice: 3 });
  await db.priceMethod("Rest of the world", "pos", { first: 500, firstPrice: 15, step: 500, stepPrice: 6, max: 2000 });

  const sg = await quote(db, [{ product_id: BOOK, quantity: 1 }], "SG");
  assert.deepEqual(
    sg.map((q) => [q.name, q.price]),
    [["Pos Indonesia (international)", "11.00"]],
  );
  // Brazil is in no zone: the default zone prices it.
  assert.deepEqual(
    (await quote(db, [{ product_id: BOOK, quantity: 1 }], "BR")).map((q) => q.price),
    ["21.00"],
  );
  // 3 books = 2700 g, over that method's 2000 g limit.
  assert.deepEqual(await quote(db, [{ product_id: BOOK, quantity: 3 }], "BR"), []);
  // No zone priced for Japan yet.
  assert.deepEqual(await quote(db, [{ product_id: BOOK, quantity: 1 }], "JP"), []);
});

test("a cart order charges catalog prices plus the chosen shipping, never what the browser says", async () => {
  const db = await createShopTestDb();
  const jnt = await jntDomestic(db);
  const { client, amounts } = paypalStub();
  const started = await start(db, client, {
    items: [
      { product_id: PRINT, quantity: 2, price: "0.01" },
      { product_id: PRODUCT, quantity: 5 },
    ],
    country: "id",
    methodId: jnt,
    address: { ...ADDRESS, total: "1.00" },
  });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  // 2 × $20 + $12 (digital, quantity forced to 1) + $1.50 for 800 g.
  assert.deepEqual([...amounts.values()], ["53.50"]);

  const order = await db.pg.query<{ total: string; subtotal: string; shipping_amount: string; shipping_label: string; shipping_country: string; fulfillment_status: string; address: Record<string, string> }>(
    "select total::text, subtotal::text, shipping_amount::text, shipping_label, shipping_country, fulfillment_status, shipping_address as address from shop_orders where status = 'awaiting_payment'",
  );
  const row = order.rows[0];
  assert.equal(row?.total, "53.50");
  assert.equal(row?.subtotal, "52.00");
  assert.equal(row?.shipping_amount, "1.50");
  assert.equal(row?.shipping_label, "J&T Express · 2–4 days");
  assert.equal(row?.shipping_country, "ID");
  assert.equal(row?.fulfillment_status, "unfulfilled");
  assert.equal(row?.address.city, "Bandung");
  assert.equal(row?.address.country, "ID");
  assert.equal("total" in (row?.address ?? {}), false);

  const items = await db.pg.query<{ title: string; quantity: number; kind: string; unit_price: string }>(
    "select title, quantity, kind, unit_price::text from shop_order_items order by title",
  );
  assert.deepEqual(items.rows, [
    { title: "A4 Print", quantity: 2, kind: "physical", unit_price: "20.00" },
    { title: "Friedenia Saga Vol. 1", quantity: 1, kind: "digital", unit_price: "12.00" },
  ]);
});

test("a physical cart needs an address and a shipping option that fits it", async () => {
  const db = await createShopTestDb();
  const jnt = await jntDomestic(db);
  const { client } = paypalStub();
  const items = [{ product_id: PRINT, quantity: 1 }];

  const noAddress = await start(db, client, { items, country: "ID", methodId: jnt });
  assert.equal(noAddress.status, 400);
  const noPhone = await start(db, client, { items, country: "ID", methodId: jnt, address: { ...ADDRESS, phone: "  " } });
  assert.equal(noPhone.status, 400);

  // J&T is a domestic option: it can't be used for a parcel to Singapore.
  const wrongZone = await start(db, client, { items, country: "SG", methodId: jnt, address: ADDRESS });
  assert.equal(wrongZone.status, 409);
  assert.match(String((wrongZone.body as { error: string }).error), /shipping option/);

  // An option that's switched off can't be picked either.
  const paxel = await db.pg.query<{ id: string }>("select id from shop_shipping_methods where carrier = 'paxel'");
  const off = await start(db, client, { items, country: "ID", methodId: paxel.rows[0]?.id, address: ADDRESS });
  assert.equal(off.status, 409);

  assert.equal((await db.pg.query("select id from shop_orders")).rows.length, 0);
});

test("a digital-only cart needs no address and pays the product price", async () => {
  const db = await createShopTestDb();
  const { client, amounts } = paypalStub();
  const started = await start(db, client, { items: [{ product_id: PRODUCT, quantity: 1 }] });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.deepEqual([...amounts.values()], ["12.00"]);
  const order = await db.pg.query<{ fulfillment_status: string | null; shipping_address: unknown }>("select fulfillment_status, shipping_address from shop_orders");
  assert.deepEqual(order.rows, [{ fulfillment_status: null, shipping_address: null }]);
});

test("paying takes stock; the last items can't be sold twice", async () => {
  const db = await createShopTestDb();
  const jnt = await jntDomestic(db);
  const first = paypalStub();
  const body = { items: [{ product_id: PRINT, quantity: 2 }], country: "ID", methodId: jnt, address: ADDRESS };

  // Two buyers both open checkout for 2 of the 3 prints.
  const a = await start(db, first.client, body, BUYER);
  const second = paypalStub("OTHER-ORDER");
  const b = await start(db, second.client, body, OTHER);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);

  const paidA = await captureSandboxOrder({ db: db.checkout, paypal: first.client, userId: BUYER }, { orderId: (a.body as { orderId: string }).orderId });
  assert.equal(paidA.status, 200, JSON.stringify(paidA.body));
  const stock = await db.pg.query<{ stock: number }>("select stock from shop_products where id = $1", [PRINT]);
  assert.equal(stock.rows[0]?.stock, 1);

  // The second buyer approves in PayPal, but only 1 is left: not captured, not paid.
  const paidB = await captureSandboxOrder({ db: db.checkout, paypal: second.client, userId: OTHER }, { orderId: (b.body as { orderId: string }).orderId });
  assert.equal(paidB.status, 409);
  assert.match(String((paidB.body as { error: string }).error), /sold out|can't be paid/);
  const statuses = await db.pg.query<{ client_id: string; status: string }>("select client_id, status from shop_orders order by client_id");
  assert.deepEqual(
    statuses.rows.map((r) => r.status),
    ["paid", "awaiting_payment"],
  );
  assert.equal((await db.pg.query<{ stock: number }>("select stock from shop_products where id = $1", [PRINT])).rows[0]?.stock, 1);

  // And a new cart for 2 is refused up front.
  const again = await start(db, second.client, body, OTHER);
  assert.equal(again.status, 409);
  assert.match(String((again.body as { error: string }).error), /sold out/);
});

test("unlimited stock (empty) never runs out", async () => {
  const db = await createShopTestDb();
  const jnt = await jntDomestic(db);
  const { client } = paypalStub();
  const started = await start(db, client, { items: [{ product_id: BOOK, quantity: 10 }], country: "ID", methodId: jnt, address: ADDRESS });
  assert.equal(started.status, 200);
  const paid = await captureSandboxOrder({ db: db.checkout, paypal: client, userId: BUYER }, { orderId: (started.body as { orderId: string }).orderId });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal((await db.pg.query<{ stock: number | null }>("select stock from shop_products where id = $1", [BOOK])).rows[0]?.stock, null);
});

test("buy-now refuses physical products: they need the cart and an address", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  const started = await start(db, client, { productId: PRINT });
  assert.equal(started.status, 400);
});

test("a newer cart retires the buyer's older unpaid cart, so only the latest can be paid", async () => {
  const db = await createShopTestDb();
  const jnt = await jntDomestic(db);
  const { client } = paypalStub();
  const body = { items: [{ product_id: PRINT, quantity: 1 }], country: "ID", methodId: jnt, address: ADDRESS };
  const older = await start(db, client, body);
  const newer = await start(db, client, { ...body, items: [{ product_id: PRINT, quantity: 2 }] });
  assert.equal(older.status, 200);
  assert.equal(newer.status, 200);
  const rows = await db.pg.query<{ status: string; total: string }>("select status, total::text from shop_orders order by created_at, ref");
  assert.deepEqual(rows.rows, [
    { status: "cancelled", total: "21.50" },
    { status: "awaiting_payment", total: "41.50" },
  ]);
  const stale = await captureSandboxOrder({ db: db.checkout, paypal: client, userId: BUYER }, { orderId: (older.body as { orderId: string }).orderId });
  assert.equal(stale.status, 409);
});

test("buyers can read their own shipping details but can't change them", async () => {
  const db = await createShopTestDb();
  const jnt = await jntDomestic(db);
  const { client } = paypalStub();
  await start(db, client, { items: [{ product_id: PRINT, quantity: 1 }], country: "ID", methodId: jnt, address: ADDRESS });
  const mine = await db.asClient<{ fulfillment_status: string }>(BUYER, "select fulfillment_status from shop_orders");
  assert.deepEqual(mine, [{ fulfillment_status: "unfulfilled" }]);
  assert.equal((await db.asClient(OTHER, "select id from shop_orders")).length, 0);
  const updated = await db.asClient(BUYER, "update shop_orders set tracking_number = 'FAKE', fulfillment_status = 'delivered' returning id").catch(() => []);
  assert.equal(updated.length, 0);
  // Active shipping options are public; switched-off ones are not.
  const visible = await db.asClient<{ name: string }>(BUYER, "select name from shop_shipping_methods");
  assert.deepEqual(
    visible.map((m) => m.name),
    ["J&T Express"],
  );
});

test("emails: physical orders mention shipping, and the shipped email carries the tracking number", () => {
  const copy = shopPurchaseEmails(
    {
      id: "o1",
      ref: 5009,
      total: "41.50",
      contact_email: "buyer@example.com",
      shipping_amount: "1.50",
      shipping_label: "J&T Express · 2–4 days",
      shipping_address: { ...ADDRESS, line2: "", country: "ID" },
    },
    [
      { title: "A4 Print", quantity: 2, kind: "physical" },
      { title: "Friedenia Saga Vol. 1", quantity: 1, kind: "digital" },
    ],
  );
  const text = copy.client.lines.join(" ");
  assert.match(copy.client.subject, /MJFS-5009/);
  assert.match(text, /A4 Print × 2 will be packed/);
  assert.match(text, /Friedenia Saga Vol\. 1 is now in your account/);
  assert.match(text, /Bandung/);
  assert.match(copy.studio.subject, /to ship/);
  assert.equal(copy.studio.cta.path, "/admin/shop/orders/o1");

  const shipped = shopShippedEmail({ ref: 5009 }, { carrier: "J&T Express", number: "JX123", url: "" }, [{ title: "A4 Print", quantity: 2 }]);
  assert.match(shipped.lines.join(" "), /JX123/);
  assert.match(shipped.subject, /MJFS-5009/);
});
