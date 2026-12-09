import assert from "node:assert/strict";
import test from "node:test";
import { captureSandboxOrder, handleSandboxWebhook } from "@/lib/payments/checkout";
import type { PaypalClient } from "@/lib/payments/paypal-client";
import { SHOP_INVOICE_PREFIX, startShopCheckout } from "@/lib/shop/checkout";
import { formatBytes, formatUsd, slugify, storageFileName } from "@/lib/shop/format";
import { shopPurchaseEmails } from "@/lib/shop/notify";
import { BUYER, DRAFT, OTHER, PRODUCT, createShopTestDb } from "@/lib/shop/shop-test-db";

const MERCHANT = "OUR-MERCHANT";

/** A PayPal sandbox stand-in that charges whatever was ordered, to the given payee. */
function paypalStub(opts: { payee?: string | null; amount?: string } = {}) {
  const invoices: string[] = [];
  let orders = 0;
  const client: PaypalClient = {
    merchantId: MERCHANT,
    async createOrder(amount, _id, ref, _key, prefix = "MJF") {
      invoices.push(`${prefix}-${ref}`);
      orders += 1;
      return { id: `ORDER-${orders}` };
    },
    async captureOrder(orderId) {
      return {
        outcome: "completed",
        orderId,
        captureId: `CAP-${orderId}`,
        amount: opts.amount ?? "12.00",
        currency: "USD",
        merchantId: opts.payee === undefined ? MERCHANT : opts.payee,
      };
    },
    async confirmOrderPayee() {
      return opts.payee ? { ok: true, merchantId: opts.payee } : { ok: false, evidence: "merchant missing" };
    },
    async verifyWebhook() {
      return true;
    },
  };
  return { client, invoices };
}

async function buy(db: Awaited<ReturnType<typeof createShopTestDb>>, paypal: PaypalClient, uid = BUYER) {
  const started = await startShopCheckout({ db: db.checkout, paypal, userId: uid, startOrder: db.starter(uid) }, { productId: PRODUCT });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const orderId = (started.body as { orderId: string }).orderId;
  const captured = await captureSandboxOrder({ db: db.checkout, paypal, userId: uid }, { orderId });
  return { orderId, captured };
}

test("a buyer pays and only then owns the product and its file", async () => {
  const db = await createShopTestDb();
  const { client, invoices } = paypalStub();
  assert.equal(await db.owns(BUYER), false);

  const { captured } = await buy(db, client);
  assert.deepEqual(captured, { status: 200, body: { ok: true, duplicate: false } });
  assert.deepEqual(invoices, [`${SHOP_INVOICE_PREFIX}-5001`]);
  assert.equal(await db.owns(BUYER), true);
  assert.equal(await db.owns(OTHER), false);

  const order = await db.pg.query<{ status: string; total: string; contact_email: string }>("select status, total::text, contact_email from shop_orders");
  assert.deepEqual(order.rows, [{ status: "paid", total: "12.00", contact_email: "buyer@example.com" }]);

  // Storage policy: the object is readable to the buyer only.
  const mine = await db.asClient<{ name: string }>(BUYER, "select name from storage.objects where bucket_id = 'shop-files'");
  const theirs = await db.asClient<{ name: string }>(OTHER, "select name from storage.objects where bucket_id = 'shop-files'");
  assert.equal(mine.length, 1);
  assert.equal(theirs.length, 0);

  // File rows (names and sizes) are listed to buyers only.
  assert.equal((await db.asClient(BUYER, "select id from shop_product_files")).length, 1);
  assert.equal((await db.asClient(OTHER, "select id from shop_product_files")).length, 0);
});

test("a signed-in visitor who has not paid cannot see or download the file", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  // Order opened, PayPal approved nothing yet.
  const started = await startShopCheckout({ db: db.checkout, paypal: client, userId: BUYER, startOrder: db.starter(BUYER) }, { productId: PRODUCT });
  assert.equal(started.status, 200);
  assert.equal(await db.owns(BUYER), false);
  assert.equal((await db.asClient(BUYER, "select name from storage.objects")).length, 0);
  assert.equal((await db.asClient(BUYER, "select id from shop_product_files")).length, 0);
  const file = await db.pg.query<{ id: string }>("select id from shop_product_files");
  await assert.rejects(() => db.asClient(BUYER, "insert into shop_downloads (file_id, client_id) values ($1, $2)", [file.rows[0]?.id, BUYER]));
});

test("a capture to someone else's PayPal account does not unlock anything", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub({ payee: "SOMEONE-ELSE" });
  const { captured } = await buy(db, client);
  assert.equal(captured.status, 409);
  assert.equal(await db.owns(BUYER), false);
  const order = await db.pg.query<{ status: string }>("select status from shop_orders");
  assert.equal(order.rows[0]?.status, "awaiting_payment");
});

test("a capture for less than the price does not unlock anything", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub({ amount: "1.00" });
  const { captured } = await buy(db, client);
  assert.equal(captured.status, 409);
  assert.equal(await db.owns(BUYER), false);
});

test("the webhook settles a shop order once, and the capture route then sees a duplicate", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  const started = await startShopCheckout({ db: db.checkout, paypal: client, userId: BUYER, startOrder: db.starter(BUYER) }, { productId: PRODUCT });
  const orderId = (started.body as { orderId: string }).orderId;
  const webhook = await handleSandboxWebhook(
    { db: db.checkout, paypal: client, expectedMerchant: MERCHANT },
    {
      headers: new Headers(),
      rawBody: JSON.stringify({
        event_type: "PAYMENT.CAPTURE.COMPLETED",
        resource: {
          id: `CAP-${orderId}`,
          status: "COMPLETED",
          amount: { currency_code: "USD", value: "12.00" },
          payee: { merchant_id: MERCHANT },
          supplementary_data: { related_ids: { order_id: orderId } },
        },
      }),
    },
  );
  assert.deepEqual(webhook, { status: 200, body: { ok: true, duplicate: false } });
  assert.equal(await db.owns(BUYER), true);
  const again = await captureSandboxOrder({ db: db.checkout, paypal: client, userId: BUYER }, { orderId });
  assert.deepEqual(again, { status: 200, body: { ok: true, duplicate: true } });
});

test("someone else cannot capture a buyer's order", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  const started = await startShopCheckout({ db: db.checkout, paypal: client, userId: BUYER, startOrder: db.starter(BUYER) }, { productId: PRODUCT });
  const orderId = (started.body as { orderId: string }).orderId;
  const stolen = await captureSandboxOrder({ db: db.checkout, paypal: client, userId: OTHER }, { orderId });
  assert.equal(stolen.status, 403);
});

test("orders are priced from the catalog and reused while unpaid", async () => {
  const db = await createShopTestDb();
  const start = db.starter(BUYER);
  const first = await start(PRODUCT);
  const second = await start(PRODUCT);
  assert.ok(first.ok && second.ok);
  assert.equal(first.shopOrderId, second.shopOrderId);

  // Price change before PayPal was involved: the open order follows the catalog.
  await db.pg.exec(`update shop_products set price = 15.00 where id = '${PRODUCT}'`);
  const third = await start(PRODUCT);
  assert.ok(third.ok);
  assert.equal(third.shopOrderId, first.shopOrderId);
  const total = await db.pg.query<{ total: string }>("select total::text from shop_orders where id = $1", [first.shopOrderId]);
  assert.equal(total.rows[0]?.total, "15.00");
});

test("a price change after the PayPal order retires the old order instead of charging the old price", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub({ amount: "15.00" });
  const opened = await startShopCheckout({ db: db.checkout, paypal: client, userId: BUYER, startOrder: db.starter(BUYER) }, { productId: PRODUCT });
  assert.equal(opened.status, 200);
  await db.pg.exec(`update shop_products set price = 15.00 where id = '${PRODUCT}'`);
  const { captured } = await buy(db, client);
  assert.equal(captured.status, 200);
  const rows = await db.pg.query<{ status: string; total: string }>("select status, total::text from shop_orders order by ref");
  assert.deepEqual(rows.rows, [
    { status: "cancelled", total: "12.00" },
    { status: "paid", total: "15.00" },
  ]);
});

test("owners cannot buy twice, drafts cannot be bought, and signed-out visitors cannot order", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  await buy(db, client);
  const again = await startShopCheckout({ db: db.checkout, paypal: client, userId: BUYER, startOrder: db.starter(BUYER) }, { productId: PRODUCT });
  assert.equal(again.status, 409);
  assert.match(String((again.body as { error: string }).error), /already own/);

  assert.deepEqual(await db.starter(BUYER)(DRAFT), { ok: false, reason: "product_not_found" });
  const anon = await db.as(null, async () => db.pg.query("select public.create_shop_order($1)", [PRODUCT]).then(() => "ok", (err: Error) => err.message));
  assert.match(String(anon), /not_signed_in/);
});

test("a refund locks the downloads again, and a refund cannot be undone into paid", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  await buy(db, client);
  await db.pg.exec("update shop_orders set status = 'refunded'");
  assert.equal(await db.owns(BUYER), false);
  assert.equal((await db.asClient(BUYER, "select name from storage.objects")).length, 0);
  await assert.rejects(() => db.pg.exec("update shop_orders set status = 'paid'"), /not_payable/);
});

test("an order cannot be marked paid by hand without a matched PayPal capture", async () => {
  const db = await createShopTestDb();
  const opened = await db.starter(BUYER)(PRODUCT);
  assert.ok(opened.ok);
  await assert.rejects(() => db.pg.query("update shop_orders set status = 'paid' where id = $1", [opened.shopOrderId]), /not_payable/);
  assert.equal(await db.owns(BUYER), false);
});

test("buyers keep seeing a product they own after it is taken off sale", async () => {
  const db = await createShopTestDb();
  const { client } = paypalStub();
  await buy(db, client);
  await db.pg.exec(`update shop_products set status = 'draft' where id = '${PRODUCT}'`);
  assert.equal((await db.asClient(BUYER, "select id from shop_products where id = $1", [PRODUCT])).length, 1);
  assert.equal((await db.asClient(OTHER, "select id from shop_products where id = $1", [PRODUCT])).length, 0);
  assert.equal((await db.asClient(BUYER, "select name from storage.objects")).length, 1);
});

test("clients cannot call the PayPal settlement functions", async () => {
  const db = await createShopTestDb();
  const check = async (role: string, fn: string) =>
    (await db.pg.query<{ allowed: boolean }>(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as allowed`)).rows[0]?.allowed;
  assert.equal(await check("authenticated", "complete_shop_paypal_capture(text,text,text,text)"), false);
  assert.equal(await check("anon", "complete_shop_paypal_capture(text,text,text,text)"), false);
  assert.equal(await check("authenticated", "reserve_shop_paypal_order(uuid,text,text)"), false);
  assert.equal(await check("anon", "create_shop_order(uuid)"), false);
  assert.equal(await check("authenticated", "create_shop_order(uuid)"), true);
  assert.equal(await check("service_role", "complete_shop_paypal_capture(text,text,text,text)"), true);
});

test("formatting helpers", () => {
  assert.equal(formatUsd("12.00"), "$12");
  assert.equal(formatUsd(12.5), "$12.50");
  assert.equal(formatUsd("nope"), "");
  assert.equal(formatBytes(0), "");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5 MB");
  assert.equal(slugify("Friedenia Saga, Vol. 1"), "friedenia-saga-vol-1");
  assert.equal(slugify("Élan — Art Book!"), "elan-art-book");
  assert.equal(storageFileName("My Comic (v2).pdf"), "My_Comic_v2_.pdf");
  assert.equal(storageFileName("../../etc"), "etc");
});

test("purchase emails point the buyer at their account, not at a file", () => {
  const copy = shopPurchaseEmails({ id: "x", ref: 5001, total: "12.00", contact_email: "buyer@example.com" }, ["Friedenia Saga Vol. 1"]);
  assert.equal(copy.client.cta.path, "/account/purchases");
  assert.match(copy.client.lines.join(" "), /MJFS-5001/);
  assert.ok(!copy.client.lines.join(" ").includes("shop-files"));
  assert.match(copy.studio.subject, /\$12/);
});
