import CleanupButton from "@/components/admin/CleanupButton";
import { deleteAllClientReferences } from "@/lib/admin/reference-cleanup-actions";
import { formatBytes } from "@/lib/commissions/reference-cleanup";

export type ClientReferencesRow = {
  clientId: string;
  name: string;
  email: string;
  files: number;
  bytes: number;
  /** Order numbers still in progress that use some of these files. */
  openOrders: number[];
};

const SHOWN = 5;

/** Admin → Files: how much each client's references take up, with one button to delete them all. */
export default function ClientReferencesPanel({ clients, seenAt }: { clients: ClientReferencesRow[]; seenAt: number }) {
  const rest = clients.slice(SHOWN);
  return (
    <section className="mb-12 flex flex-col border border-line p-5">
      <h2 className="text-body font-semibold text-ink">References by client</h2>
      <p className="mt-1 max-w-xl text-body-sm text-pretty text-ink-muted">
        Delete everything one client attached, across all their orders. Deliveries, briefs and messages are kept.
      </p>
      <ClientList clients={clients.slice(0, SHOWN)} seenAt={seenAt} />
      {rest.length > 0 && (
        <details className="border-t border-line pt-4">
          <summary className="cursor-pointer text-body-sm font-medium text-ink-muted hover:text-ink">
            {rest.length} more client{rest.length === 1 ? "" : "s"}
          </summary>
          <ClientList clients={rest} seenAt={seenAt} />
        </details>
      )}
    </section>
  );
}

function ClientList({ clients, seenAt }: { clients: ClientReferencesRow[]; seenAt: number }) {
  return (
    <ul className="mt-3 divide-y divide-line">
      {clients.map((client) => (
        <li key={client.clientId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-body-sm font-medium text-ink">{client.name}</span>
            {client.email && client.email !== client.name && (
              <span className="truncate text-body-sm text-ink-muted">{client.email}</span>
            )}
            <span className="font-mono text-label text-ink-faint">
              {countFiles(client.files)} · {formatBytes(client.bytes)}
              {client.openOrders.length > 0 && ` · in use on open ${orderList(client.openOrders)}`}
            </span>
          </div>
          <form action={deleteAllClientReferences.bind(null, client.clientId, client.name, seenAt)} className="shrink-0">
            <CleanupButton
              confirmText={confirmText(client)}
              pendingText="Deleting…"
              label={`Delete all references from ${client.name}`}
            >
              Delete all
            </CleanupButton>
          </form>
        </li>
      ))}
    </ul>
  );
}

function countFiles(n: number) {
  return `${n} reference${n === 1 ? "" : "s"}`;
}

function orderList(refs: number[]) {
  return `order${refs.length === 1 ? "" : "s"} ${refs.map((ref) => `#${ref}`).join(", ")}`;
}

function confirmText(client: ClientReferencesRow) {
  const what = `Permanently delete ${countFiles(client.files)} from ${client.name} (${formatBytes(client.bytes)})?`;
  const open = client.openOrders.length
    ? `\n\nSome are for open ${orderList(client.openOrders)}. Download them first if you still need them.`
    : "";
  return `${what}${open}\n\nThis can't be undone.`;
}
