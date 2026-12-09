import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  CheckoutDbError,
  type CheckoutDb,
  type CheckoutFailure,
  type CheckoutRecord,
} from "@/lib/payments/checkout-db";
import type { CartOrderStarter, StartOrderFailure, ShopOrderStarter } from "@/lib/shop/checkout";

const migration = readFileSync(new URL("../../../supabase/migrations/0058_shop_digital.sql", import.meta.url), "utf8");
const physicalMigration = readFileSync(new URL("../../../supabase/migrations/0059_shop_physical.sql", import.meta.url), "utf8");

export const BUYER = "22222222-2222-4222-8222-222222222222";
export const OTHER = "33333333-3333-4333-8333-333333333333";
export const PRODUCT = "44444444-4444-4444-8444-444444444444";
export const DRAFT = "55555555-5555-4555-8555-555555555555";
/** A 400 g print with 3 in stock. */
export const PRINT = "66666666-6666-4666-8666-666666666666";
/** A 900 g book, unlimited stock. */
export const BOOK = "77777777-7777-4777-8777-777777777777";

const REASONS: CheckoutFailure[] = [
  "amount_mismatch",
  "not_payable",
  "capture_mismatch",
  "order_not_found",
  "invalid_capture",
  "missing_price",
  "request_not_found",
  "invalid_order",
];
const START_FAILURES: StartOrderFailure[] = [
  "already_owned",
  "product_not_found",
  "capture_in_progress",
  "not_signed_in",
  "out_of_stock",
  "shipping_unavailable",
  "address_required",
  "invalid_cart",
];

/** A PGlite database with 0058 and 0059 applied, Supabase's auth and storage stubbed. */
export async function createShopTestDb() {
  const pg = new PGlite();
  await pg.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid', true), '')::uuid
    $$;
    create schema if not exists storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id bigserial primary key, bucket_id text, name text);
    alter table storage.objects enable row level security;
    create or replace function public.is_admin() returns boolean language sql stable as $$
      select coalesce(current_setting('test.admin', true), '') = 'on'
    $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    grant usage on schema public, auth, storage to anon, authenticated, service_role;
    insert into auth.users values ('${BUYER}', 'buyer@example.com'), ('${OTHER}', 'other@example.com');
  `);
  await pg.exec(migration);
  await pg.exec(physicalMigration);
  await pg.exec(`
    grant select on all tables in schema public to anon, authenticated;
    grant insert on public.shop_downloads to authenticated;
    grant select on storage.objects to authenticated;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    insert into public.shop_products (id, slug, title, price, status)
      values ('${PRODUCT}', 'friedenia-vol-1', 'Friedenia Saga Vol. 1', 12.00, 'published'),
             ('${DRAFT}', 'secret-draft', 'Unreleased', 5.00, 'draft');
    insert into public.shop_product_files (product_id, storage_path, file_name, size_bytes)
      values ('${PRODUCT}', '${PRODUCT}/vol1.pdf', 'Friedenia Vol 1.pdf', 1000);
    insert into storage.objects (bucket_id, name) values ('shop-files', '${PRODUCT}/vol1.pdf');
    insert into public.shop_products (id, slug, title, price, status, kind, weight_grams, stock)
      values ('${PRINT}', 'print-a4', 'A4 Print', 20.00, 'published', 'physical', 400, 3),
             ('${BOOK}', 'friedenia-book', 'Friedenia Saga, printed', 30.00, 'published', 'physical', 900, null);
  `);

  async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
    await pg.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
    try {
      return await fn();
    } finally {
      await pg.query("select set_config('test.uid', '', false)");
    }
  }

  function reasonOf(err: unknown): CheckoutFailure | null {
    const message = err instanceof Error ? err.message : "";
    return REASONS.find((code) => message.includes(code)) ?? null;
  }

  async function call(fn: string, args: unknown[]): Promise<unknown> {
    const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
    const result = await pg.query<Record<string, unknown>>(`select public.${fn}(${placeholders}) as value`, args);
    return result.rows[0]?.value;
  }

  async function guarded<T, F>(run: () => Promise<T>, fallback: (reason: CheckoutFailure) => F): Promise<T | F> {
    try {
      return await run();
    } catch (err) {
      const reason = reasonOf(err);
      if (!reason) throw err;
      return fallback(reason);
    }
  }

  async function readCheckout(column: "shop_order_id" | "order_id", value: string): Promise<CheckoutRecord | null> {
    const result = await pg.query<Record<string, unknown>>(`select *, amount::text as amount_text from shop_paypal_checkouts where ${column} = $1`, [value]);
    const row = result.rows[0];
    if (!row) return null;
    const disposition = row.capture_disposition;
    return {
      requestId: String(row.shop_order_id),
      orderId: typeof row.order_id === "string" ? row.order_id : null,
      captureId: typeof row.capture_id === "string" ? row.capture_id : null,
      capturePending: row.capture_pending === true,
      disposition: disposition === "uncertain" || disposition === "held" || disposition === "matched" ? disposition : "open",
      expectedMerchant: typeof row.expected_merchant === "string" ? row.expected_merchant : null,
      merchantProven: row.merchant_proven === true,
      amount: Number(row.amount_text).toFixed(2),
      currency: "USD" as const,
      capturedAt: row.captured_at ? String(row.captured_at) : null,
    };
  }

  /** The service-role side of checkout, as SHOP_CHECKOUT drives it against Supabase. */
  const checkout: CheckoutDb = {
    async getRequest(id) {
      const result = await pg.query<{ id: string; client_id: string; status: string; total: string; currency: string; ref: number; paid_at: string | null }>(
        "select id, client_id, status, total::text as total, currency, ref::int as ref, paid_at::text from shop_orders where id = $1",
        [id],
      );
      const row = result.rows[0];
      if (!row) return null;
      return { id: row.id, clientId: row.client_id, status: row.status, finalPrice: row.total, currency: row.currency, ref: row.ref, paidAt: row.paid_at };
    },
    getCheckoutByRequest: (id) => readCheckout("shop_order_id", id),
    getCheckoutByOrder: (orderId) => readCheckout("order_id", orderId),
    reserveOrder: (input) =>
      guarded(
        async () => {
          const value = String(await call("reserve_shop_paypal_order", [input.requestId, input.amount, input.currency]));
          if (value === "create") return { ok: true as const, orderId: null };
          if (value.startsWith("reuse:")) return { ok: true as const, orderId: value.slice(6) };
          throw new CheckoutDbError();
        },
        (reason) => ({ ok: false as const, reason }),
      ),
    attachOrder: (input) =>
      guarded(
        async () => ({ ok: true as const, orderId: String(await call("attach_shop_paypal_order", [input.requestId, input.orderId, input.amount, input.currency])) }),
        (reason) => ({ ok: false as const, reason }),
      ),
    beginCapture: (orderId) =>
      guarded(
        async () => {
          const state = await call("begin_shop_paypal_capture", [orderId]);
          if (state === "ready" || state === "pending" || state === "done") return { ok: true as const, state };
          throw new CheckoutDbError();
        },
        (reason) => ({ ok: false as const, reason: reason === "order_not_found" ? ("order_not_found" as const) : ("not_payable" as const) }),
      ),
    async releaseCapture(orderId) {
      await call("release_shop_paypal_capture", [orderId]);
    },
    async holdCapture(input) {
      await call("hold_shop_paypal_capture", [input.orderId, input.captureId ?? "", input.evidence, input.kind]);
    },
    async noteExpectedMerchant(orderId, merchantId) {
      await call("note_shop_paypal_merchant", [orderId, merchantId]);
    },
    async proveMerchant(orderId, merchantId) {
      const proof = await call("prove_shop_paypal_merchant", [orderId, merchantId]);
      if (proof === "proven" || proof === "rejected" || proof === "unconfigured") return proof;
      throw new CheckoutDbError();
    },
    completeCapture: (input) =>
      guarded(
        async () => {
          const value = await call("complete_shop_paypal_capture", [input.orderId, input.captureId, input.amount, input.currency]);
          if (value === "completed" || value === "duplicate" || value === "held") return { ok: true as const, result: value };
          throw new CheckoutDbError();
        },
        (reason) => ({ ok: false as const, reason }),
      ),
  };

  /** create_shop_order as the given buyer. */
  function starter(uid: string): ShopOrderStarter {
    return (productId) =>
      as(uid, async () => {
        try {
          return { ok: true as const, shopOrderId: String(await call("create_shop_order", [productId])) };
        } catch (err) {
          const message = err instanceof Error ? err.message : "";
          const reason = START_FAILURES.find((code) => message.includes(code));
          if (!reason) throw err;
          return { ok: false as const, reason };
        }
      });
  }

  /** create_shop_cart_order as the given buyer. */
  function cartStarter(uid: string | null): CartOrderStarter {
    return (cart) =>
      as(uid, async () => {
        try {
          const result = await pg.query<{ value: string }>("select public.create_shop_cart_order($1::jsonb, $2, $3::uuid, $4::jsonb) as value", [
            JSON.stringify(cart.items),
            cart.country,
            cart.methodId,
            cart.address ? JSON.stringify(cart.address) : null,
          ]);
          return { ok: true as const, shopOrderId: String(result.rows[0]?.value) };
        } catch (err) {
          const message = err instanceof Error ? err.message : "";
          const reason = START_FAILURES.find((code) => message.includes(code));
          if (!reason) throw err;
          return { ok: false as const, reason };
        }
      });
  }

  /** Switches on a shipping method with a price, by zone name and carrier. Returns its id. */
  async function priceMethod(zone: string, carrier: string, prices: { first: number; firstPrice: number; step: number; stepPrice: number; max?: number | null }) {
    const result = await pg.query<{ id: string }>(
      `update shop_shipping_methods m set active = true, first_grams = $3, first_price = $4, step_grams = $5, step_price = $6, max_grams = $7
       from shop_shipping_zones z where z.id = m.zone_id and z.name = $1 and m.carrier = $2 returning m.id`,
      [zone, carrier, prices.first, prices.firstPrice, prices.step, prices.stepPrice, prices.max ?? null],
    );
    const id = result.rows[0]?.id;
    if (!id) throw new Error(`no ${carrier} method in ${zone}`);
    return id;
  }

  /** Runs a query as the `authenticated` role with RLS on, signed in as uid. */
  async function asClient<T extends Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) {
    return as(uid, async () => {
      await pg.exec("set role authenticated");
      try {
        return (await pg.query<T>(sql, params)).rows;
      } finally {
        await pg.exec("reset role");
      }
    });
  }

  return {
    pg,
    checkout,
    starter,
    cartStarter,
    priceMethod,
    as,
    asClient,
    async owns(uid: string, productId = PRODUCT) {
      return as(uid, async () => (await call("owns_shop_product", [productId])) === true);
    },
    async orderStatus(id: string) {
      const result = await pg.query<{ status: string; paid_at: string | null }>("select status, paid_at::text from shop_orders where id = $1", [id]);
      return result.rows[0] ?? null;
    },
  };
}
