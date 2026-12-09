import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/admin/PageHeader";
import { Field, fieldInputClasses } from "@/components/admin/Field";
import ActionForm from "@/components/admin/shop/ActionForm";
import ConfirmButton from "@/components/admin/shop/ConfirmButton";
import ShippingMethodFields from "@/components/admin/shop/ShippingMethodFields";
import { deleteShippingMethod, deleteShippingZone, saveShippingMethod, saveShippingZone } from "@/lib/admin/shop-actions";
import { formatUsd } from "@/lib/shop/format";
import type { ShippingMethodRow, ShippingZoneRow } from "@/lib/shop/types";

/** Same formula as shop_method_price() in the database, for the examples only. */
function priceFor(m: ShippingMethodRow, grams: number): number | null {
  if (m.max_grams !== null && grams > m.max_grams) return null;
  const extra = Math.max(0, grams - m.first_grams);
  return Number(m.first_price) + Math.ceil(extra / m.step_grams) * Number(m.step_price);
}

const EXAMPLES = [250, 1000, 2500];

export default async function ShippingPage() {
  const supabase = await createClient();
  const [{ data: zoneRows, error }, { data: methodRows }] = await Promise.all([
    supabase.from("shop_shipping_zones").select("*").order("sort_order").order("created_at"),
    supabase.from("shop_shipping_methods").select("*").order("sort_order").order("created_at"),
  ]);

  if (error) {
    return (
      <div>
        <PageHeader title="Shipping" backHref="/admin/shop" backLabel="Shop" />
        <p className="border border-accent/40 bg-bg-raised px-4 py-3 text-body-sm text-ink">
          Shipping tables aren&apos;t in the database yet. Apply <code>supabase/migrations/0059_shop_physical.sql</code> in the Supabase SQL editor
          (after 0058), then reload.
        </p>
      </div>
    );
  }

  const zones = (zoneRows as ShippingZoneRow[]) ?? [];
  const methods = (methodRows as ShippingMethodRow[]) ?? [];
  const liveCount = methods.filter((m) => m.active).length;

  return (
    <div className="flex flex-col gap-12">
      <PageHeader
        title="Shipping"
        backHref="/admin/shop"
        backLabel="Shop"
        description="Where you ship and what it costs. Checkout finds the buyer's zone from their country, adds up the parcel weight, and offers every option that's switched on."
      />

      <div className="flex flex-col gap-2 border border-accent/40 bg-bg-raised px-4 py-3 text-body-sm text-ink">
        <p>
          <strong>How prices work:</strong> the first weight costs one price, then every extra step (or part of one) adds another. For example J&amp;T at
          first 1000 g = $1.50, each extra 1000 g = $1.00 means a 2.3 kg parcel costs $1.50 + 2 × $1.00 = $3.50.
        </p>
        <p className="text-ink-muted">
          Prices are in USD because checkout is in USD. Take the courier&apos;s rupiah tariff from your city, convert it, and round up a little for
          packing. {liveCount === 0 ? "Nothing is switched on yet, so buyers can't check out physical items until you turn on at least one option." : ""}
        </p>
      </div>

      {zones.map((zone) => {
        const zoneMethods = methods.filter((m) => m.zone_id === zone.id);
        return (
          <section key={zone.id} className="flex flex-col gap-6 border-t border-line pt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-body-lg font-semibold text-ink">{zone.name}</h2>
              <span className="text-body-sm text-ink-muted">
                {zone.is_default ? "Every country not in another zone" : `${zone.countries.length} countries: ${zone.countries.join(", ")}`}
              </span>
            </div>

            <details className="border border-line px-4 py-3">
              <summary className="cursor-pointer text-body-sm font-medium text-ink">Edit zone</summary>
              <div className="mt-4 flex flex-col gap-4">
                <ActionForm action={saveShippingZone.bind(null, zone.id)} submitLabel="Save zone">
                  <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <Field label="Zone name">
                      <input name="name" required defaultValue={zone.name} className={fieldInputClasses} />
                    </Field>
                    <Field label="Order">
                      <input name="sort_order" type="number" defaultValue={zone.sort_order} className={fieldInputClasses} />
                    </Field>
                  </div>
                  {zone.is_default ? (
                    <input type="hidden" name="countries" value="" />
                  ) : (
                    <Field label="Countries — two-letter codes separated by commas, e.g. SG, MY, TH">
                      <textarea name="countries" rows={2} defaultValue={zone.countries.join(", ")} className={`${fieldInputClasses} font-mono`} />
                    </Field>
                  )}
                </ActionForm>
                {!zone.is_default ? (
                  <ConfirmButton label="Delete zone" confirmLabel="Delete zone and its options" action={deleteShippingZone.bind(null, zone.id)} />
                ) : null}
              </div>
            </details>

            {zoneMethods.length === 0 ? <p className="text-body-sm text-ink-muted">No shipping options in this zone yet.</p> : null}
            {zoneMethods.map((m) => (
              <div key={m.id} className="flex flex-col gap-3 border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-body font-medium text-ink">
                    {m.name}
                    <span className={m.active ? "ml-3 text-body-sm text-success" : "ml-3 text-body-sm text-ink-faint"}>{m.active ? "On" : "Off"}</span>
                  </span>
                  <span className="text-[13px] text-ink-faint">
                    {EXAMPLES.map((g) => {
                      const p = priceFor(m, g);
                      return `${g >= 1000 ? `${g / 1000} kg` : `${g} g`}: ${p === null ? "too heavy" : formatUsd(p.toFixed(2)) || "$0"}`;
                    }).join(" · ")}
                  </span>
                </div>
                <ActionForm action={saveShippingMethod.bind(null, m.id, zone.id)} submitLabel="Save option">
                  <ShippingMethodFields method={m} />
                </ActionForm>
                <div>
                  <ConfirmButton label="Delete option" confirmLabel="Delete for good" action={deleteShippingMethod.bind(null, m.id)} />
                </div>
              </div>
            ))}

            <details className="border border-dashed border-line px-4 py-3">
              <summary className="cursor-pointer text-body-sm font-medium text-ink">Add a shipping option to {zone.name}</summary>
              <div className="mt-4">
                <ActionForm action={saveShippingMethod.bind(null, null, zone.id)} submitLabel="Add option" savedLabel="Added." resetOnSuccess>
                  <ShippingMethodFields />
                </ActionForm>
              </div>
            </details>
          </section>
        );
      })}

      <section className="flex flex-col gap-4 border-t border-line pt-8">
        <h2 className="text-body-lg font-semibold text-ink">Add a zone</h2>
        <p className="text-body-sm text-ink-muted">
          A country can only sit in one zone; if it&apos;s listed twice, the zone with the lower order wins.
        </p>
        <ActionForm action={saveShippingZone.bind(null, null)} submitLabel="Add zone" savedLabel="Added." resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Field label="Zone name">
              <input name="name" required className={fieldInputClasses} placeholder="Middle East" />
            </Field>
            <Field label="Order">
              <input name="sort_order" type="number" defaultValue={zones.length} className={fieldInputClasses} />
            </Field>
          </div>
          <Field label="Countries — two-letter codes separated by commas">
            <textarea name="countries" rows={2} className={`${fieldInputClasses} font-mono`} placeholder="AE, SA, QA" />
          </Field>
        </ActionForm>
      </section>
    </div>
  );
}
