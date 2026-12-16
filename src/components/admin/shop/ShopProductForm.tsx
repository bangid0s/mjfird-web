"use client";

import { useState } from "react";
import { Field, FieldSection, fieldInputClasses } from "@/components/admin/Field";
import GalleryUploader from "@/components/admin/GalleryUploader";
import ImageUploader from "@/components/admin/ImageUploader";
import SubmitButton, { FormActions } from "@/components/admin/SubmitButton";
import type { ShopProductKind, ShopProductRow } from "@/lib/shop/types";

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
  submitLabel?: string | ((kind: ShopProductKind) => string);
}) {
  const [kind, setKind] = useState<ShopProductKind>(product?.kind ?? "digital");
  const label = typeof submitLabel === "function" ? submitLabel(kind) : submitLabel;
  return (
    <form action={action} className="flex flex-col gap-10">
      <FieldSection title="Type" description="Digital: the buyer downloads files from their account. Physical: you ship it, and shipping is added at checkout.">
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["digital", "Digital download", "Novel PDF, comic, art pack. Pay once, download any time."],
              ["physical", "Physical item", "Print, printed book, merch. Needs a weight for shipping."],
            ] as const
          ).map(([value, title, hint]) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-3 border border-line px-4 py-4 hover:border-line-strong has-[:checked]:border-accent has-[:checked]:bg-bg-raised"
            >
              <input
                type="radio"
                name="kind"
                value={value}
                checked={kind === value}
                onChange={() => setKind(value)}
                className="mt-1 accent-[var(--color-accent)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-body-sm font-medium text-ink">{title}</span>
                <span className="text-[13px] leading-snug text-ink-faint">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </FieldSection>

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
        <Field label="Description tab — the story of the product. Blank lines start a new paragraph">
          <textarea name="description" rows={8} defaultValue={product?.description ?? ""} className={`${fieldInputClasses} resize-y`} />
        </Field>
        <Field label="Product details tab — one per line. “Label: value” shows as a table, e.g. Size: A4 (21 × 29.7 cm)">
          <textarea
            name="details"
            rows={5}
            defaultValue={product?.details ?? ""}
            className={`${fieldInputClasses} resize-y`}
            placeholder={kind === "digital" ? "Pages: 84\nFormat: PDF + EPUB\nLanguage: English" : "Size: A4 (21 × 29.7 cm)\nPaper: 300gsm matte\nEdition: Open"}
          />
        </Field>
        <Field label="Note tab — what to know before buying: licence, colours, delivery. Leave empty to hide the tab">
          <textarea
            name="note"
            rows={4}
            defaultValue={product?.note ?? ""}
            className={`${fieldInputClasses} resize-y`}
            placeholder={kind === "digital" ? "For personal use only. No refunds once the files are downloaded." : "Colours may look slightly different from your screen. Ships within 3–5 working days."}
          />
        </Field>
        <Field label={kind === "digital" ? "What's included — e.g. PDF + EPUB, 84 pages" : "Format — e.g. A4 giclée print on 300gsm paper, unframed"}>
          <input name="format_note" defaultValue={product?.format_note ?? ""} className={fieldInputClasses} />
        </Field>
        <ImageUploader name="cover_url" label="Cover image — shown publicly, so use a preview, not the full art" initialUrl={product?.cover_url} />
        <GalleryUploader
          name="gallery"
          label="More images — shown after the cover on the product page: details, back, mockups, page spreads. Drop several at once; use the arrows to reorder"
          initial={product?.gallery}
        />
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

      {kind === "physical" ? (
        <FieldSection title="Shipping and stock" description="The weight prices shipping at checkout. Weigh it packed, box or tube included.">
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label="Shipping weight (grams) — packed, e.g. 350">
              <input
                name="weight_grams"
                type="number"
                min={1}
                max={30000}
                required
                defaultValue={product?.weight_grams || ""}
                className={fieldInputClasses}
                placeholder="350"
              />
            </Field>
            <Field label="Stock — leave empty for print-on-demand / unlimited">
              <input name="stock" type="number" min={0} max={100000} defaultValue={product?.stock ?? ""} className={fieldInputClasses} />
            </Field>
          </div>
          <Field label="Customs description — short, in English, for overseas parcels">
            <input
              name="customs_description"
              maxLength={120}
              defaultValue={product?.customs_description ?? ""}
              className={fieldInputClasses}
              placeholder="Printed art print (paper)"
            />
          </Field>
          <p className="text-[13px] text-ink-faint">Stock goes down by itself when an order is paid. At 0 the product shows as sold out.</p>
        </FieldSection>
      ) : null}

      {filesSlot && kind === "digital" ? (
        <FieldSection
          title="Files"
          description="What the buyer downloads. Stored privately: only buyers of this product can fetch them, from their account."
        >
          {filesSlot}
        </FieldSection>
      ) : null}

      <FormActions>
        <SubmitButton pendingLabel="Saving and uploading…">{label ?? (product ? "Save product" : "Create product")}</SubmitButton>
      </FormActions>
    </form>
  );
}
