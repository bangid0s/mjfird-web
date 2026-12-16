import type { ProductTab } from "@/components/shop/ProductTabs";
import type { ShopProductRow } from "@/lib/shop/types";

type ProductForTabs = Pick<ShopProductRow, "kind" | "description" | "details" | "note" | "format_note" | "weight_grams">;

function toParagraphs(text: string | null | undefined) {
  return (text ?? "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function Prose({ text }: { text: string }) {
  return (
    <div className="flex max-w-[65ch] flex-col gap-4 text-body text-pretty text-ink-muted">
      {toParagraphs(text).map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  );
}

/**
 * Description, Product details and Note, each only when it has something to
 * say. Details always lists the type and format the shop already knows, then
 * the admin's own lines: "Label: value" lines join the table, others follow it.
 */
export function buildProductTabs(product: ProductForTabs): ProductTab[] {
  const tabs: ProductTab[] = [];
  const physical = product.kind === "physical";

  if (toParagraphs(product.description).length) {
    tabs.push({ id: "description", label: "Description", content: <Prose text={product.description} /> });
  }

  const specs: [string, string][] = [["Type", physical ? "Physical item, shipped" : "Digital download"]];
  if (product.format_note) specs.push([physical ? "Format" : "Included", product.format_note]);
  if (physical && product.weight_grams > 0) specs.push(["Shipping weight", `${product.weight_grams.toLocaleString("en-US")} g, packed`]);
  const extra: string[] = [];
  for (const raw of (product.details ?? "").split("\n")) {
    const line = raw.trim().replace(/^[-•*]\s*/, "");
    if (!line) continue;
    const match = line.match(/^([^:]{1,40}):\s*(.+)$/);
    if (match) specs.push([match[1].trim(), match[2].trim()]);
    else extra.push(line);
  }
  tabs.push({
    id: "details",
    label: "Product details",
    content: (
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] text-body-sm">
          {specs.map(([term, value], i) => (
            <div key={i} className="col-span-2 grid grid-cols-subgrid gap-x-6 border-b border-line py-3">
              <dt className="spec text-ink-faint">{term}</dt>
              <dd className="text-pretty text-ink">{value}</dd>
            </div>
          ))}
        </dl>
        {extra.length ? (
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body-sm text-ink-muted marker:text-ink-faint">
            {extra.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        ) : null}
      </div>
    ),
  });

  if (toParagraphs(product.note).length) {
    tabs.push({
      id: "note",
      label: "Note",
      content: (
        <div className="border-l-2 border-accent bg-bg-raised py-4 pl-5 pr-4">
          <Prose text={product.note} />
        </div>
      ),
    });
  }

  return tabs;
}
