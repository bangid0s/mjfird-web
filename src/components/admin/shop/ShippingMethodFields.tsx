import { Field, fieldInputClasses } from "@/components/admin/Field";
import { CARRIER_LABEL, type ShippingCarrier, type ShippingMethodRow } from "@/lib/shop/types";

/** The fields of one shipping option, shared by the edit and add forms. */
export default function ShippingMethodFields({ method }: { method?: ShippingMethodRow }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)]">
        <Field label="Name buyers see">
          <input name="name" required defaultValue={method?.name ?? ""} className={fieldInputClasses} placeholder="J&T Express Reguler" />
        </Field>
        <Field label="Courier">
          <select name="carrier" defaultValue={method?.carrier ?? "jnt"} className={fieldInputClasses}>
            {(Object.keys(CARRIER_LABEL) as ShippingCarrier[]).map((c) => (
              <option key={c} value={c}>
                {CARRIER_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Delivery estimate">
          <input name="estimate" defaultValue={method?.estimate ?? ""} className={fieldInputClasses} placeholder="2–4 days" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-5">
        <Field label="First (g)">
          <input name="first_grams" type="number" min={1} required defaultValue={method?.first_grams ?? 1000} className={fieldInputClasses} />
        </Field>
        <Field label="Price first (USD)">
          <input name="first_price" inputMode="decimal" defaultValue={method ? String(method.first_price) : "0"} className={fieldInputClasses} />
        </Field>
        <Field label="Each extra (g)">
          <input name="step_grams" type="number" min={1} required defaultValue={method?.step_grams ?? 1000} className={fieldInputClasses} />
        </Field>
        <Field label="Price per extra (USD)">
          <input name="step_price" inputMode="decimal" defaultValue={method ? String(method.step_price) : "0"} className={fieldInputClasses} />
        </Field>
        <Field label="Max weight (g)">
          <input name="max_grams" type="number" min={1} defaultValue={method?.max_grams ?? ""} className={fieldInputClasses} placeholder="no limit" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-body-sm text-ink">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={method?.active ?? false} className="accent-[var(--color-accent)]" />
          On (buyers can pick it)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="tracked" defaultChecked={method?.tracked ?? true} className="accent-[var(--color-accent)]" />
          Has tracking
        </label>
        <label className="flex items-center gap-2 text-ink-muted">
          <input type="checkbox" name="free_ok" className="accent-[var(--color-accent)]" />
          Free shipping on purpose
        </label>
        <label className="flex items-center gap-2 text-ink-muted">
          Order
          <input name="sort_order" type="number" defaultValue={method?.sort_order ?? 0} className={`${fieldInputClasses} w-20 py-1.5`} />
        </label>
      </div>
    </div>
  );
}
