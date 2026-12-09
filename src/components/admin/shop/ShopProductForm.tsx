import { Field, FieldSection, fieldInputClasses } from "@/components/admin/Field";
import ImageUploader from "@/components/admin/ImageUploader";
import SubmitButton, { FormActions } from "@/components/admin/SubmitButton";
import type { ShopProductRow } from "@/lib/shop/types";

export default function ShopProductForm({
  product,
  action,
  filesSlot,
  submitLabel,
}: {
  product?: ShopProductRow;
  action: (formData: FormData) => void | Promise<void>;
  /** Rendered as a Files section inside the form (the new-product page picks files here). */
  filesSlot?: React.ReactNode;
  submitLabel?: string;
}) {
  return (
    <form action={action} className="flex flex-col gap-10">
      <FieldSection title="Product" description="What buyers see in the shop and on the product page.">
        <Field label="Title">
          <input name="title" required defaultValue={product?.title ?? ""} className={fieldInputClasses} placeholder="Friedenia Saga, Vol. 1" />
        </Field>
        <Field label="URL slug — leave empty to make one from the title">
          <input name="slug" defaultValue={product?.slug ?? ""} className={fieldInputClasses} placeholder="friedenia-saga-vol-1" />
        </Field>
        <Field label="Summary — one line under the title, also used for link previews">
          <input name="summary" defaultValue={product?.summary ?? ""} className={fieldInputClasses} />
        </Field>
        <Field label="Description — blank lines start a new paragraph">
          <textarea name="description" rows={8} defaultValue={product?.description ?? ""} className={`${fieldInputClasses} resize-y`} />
        </Field>
        <Field label="What's included — e.g. PDF + EPUB, 84 pages">
          <input name="format_note" defaultValue={product?.format_note ?? ""} className={fieldInputClasses} />
        </Field>
        <ImageUploader name="cover_url" label="Cover image — shown publicly, so use a preview, not the full art" initialUrl={product?.cover_url} />
      </FieldSection>

      <FieldSection title="Price and visibility" description="Prices are in USD, the currency PayPal checkout uses.">
        <div className="grid gap-6 sm:grid-cols-3">
          <Field label="Price (USD)">
            <input
              name="price"
              required
              inputMode="decimal"
              pattern="^\d+(\.\d{1,2})?$"
              defaultValue={product ? String(product.price) : ""}
              className={fieldInputClasses}
              placeholder="12.00"
            />
          </Field>
          <Field label="Status">
            <select name="status" defaultValue={product?.status ?? "draft"} className={fieldInputClasses}>
              <option value="draft">Draft (hidden)</option>
              <option value="published">Published (on sale)</option>
            </select>
          </Field>
          <Field label="Order — lower shows first">
            <input name="sort_order" type="number" defaultValue={product?.sort_order ?? 0} className={fieldInputClasses} />
          </Field>
        </div>
        <p className="text-[13px] text-ink-faint">
          Changing the price only affects new orders. Buyers keep what they paid for even if you set the product back to Draft.
        </p>
      </FieldSection>

      {filesSlot ? (
        <FieldSection
          title="Files"
          description="What the buyer downloads. Stored privately: only buyers of this product can fetch them, from their account."
        >
          {filesSlot}
        </FieldSection>
      ) : null}

      <FormActions>
        <SubmitButton pendingLabel="Saving and uploading…">{submitLabel ?? (product ? "Save product" : "Create product")}</SubmitButton>
      </FormActions>
    </form>
  );
}
