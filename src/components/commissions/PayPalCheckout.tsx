"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { trackEvent } from "@/lib/track";

const orderResponse = z.object({ orderId: z.string().min(1) });
const captureResponse = z.object({ ok: z.literal(true) });
const approvedOrder = z.object({ orderID: z.string().min(1) });

type ButtonsOptions = {
  createOrder: () => Promise<string>;
  onApprove: (data: unknown) => Promise<void>;
  onError: () => void;
  onCancel: () => void;
};

type ButtonActions = {
  render: (el: HTMLElement) => Promise<void>;
  close: () => void;
};

function readProperty(source: object, key: string): unknown {
  if (!(key in source)) return undefined;
  return Reflect.get(source, key);
}

function readButtons(namespace: unknown, options: ButtonsOptions): ButtonActions | null {
  if (typeof namespace !== "object" || namespace === null) return null;
  const factory = readProperty(namespace, "Buttons");
  if (typeof factory !== "function") return null;
  const created: unknown = Reflect.apply(factory, namespace, [options]);
  if (typeof created !== "object" || created === null) return null;
  const render = readProperty(created, "render");
  if (typeof render !== "function") return null;
  const close = readProperty(created, "close");
  return {
    render: (el) => {
      const result = Reflect.apply(render, created, [el]);
      return result instanceof Promise ? result.then(() => undefined) : Promise.resolve();
    },
    close: () => {
      if (typeof close === "function") Reflect.apply(close, created, []);
    },
  };
}

class PaymentError extends Error {
  /** The server's own message, when it sent one worth showing. */
  readonly userMessage: string | null;
  constructor(userMessage: string | null) {
    super("payment");
    this.userMessage = userMessage;
  }
}

async function postJson(path: string, body: unknown): Promise<unknown> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = typeof payload === "object" && payload !== null && "error" in payload ? payload.error : null;
    throw new PaymentError(typeof error === "string" ? error : null);
  }
  return payload;
}

export function PayPalCheckout({
  requestId,
  clientId,
  amount,
  orderPath = "/api/payments/paypal/order",
  capturePath = "/api/payments/paypal/capture",
  orderPayload,
  successHref,
  getPayload,
  onPaid,
  note = "Pay the final price in USD. Card details stay with PayPal.",
}: {
  /** The commission request being paid. Ignored when orderPayload is given. */
  requestId?: string;
  clientId: string;
  /** What the client is paying, for the purchase event. */
  amount?: number;
  orderPath?: string;
  capturePath?: string;
  /** Body for the order call, e.g. { productId } for the shop. Defaults to { requestId }. */
  orderPayload?: Record<string, string>;
  /** Where to go once paid. Without it the page refreshes in place. */
  successHref?: string;
  /** Builds the order body at the moment the buyer clicks, e.g. from a cart and address form. Wins over orderPayload. */
  getPayload?: () => unknown;
  /** Runs after a confirmed capture, before navigating (e.g. to empty the cart). */
  onPaid?: () => void;
  note?: string;
}) {
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const payloadKey = JSON.stringify(orderPayload ?? { requestId: requestId ?? "" });
  // Read through refs so typing in a form doesn't reload the PayPal buttons.
  const getPayloadRef = useRef(getPayload);
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    getPayloadRef.current = getPayload;
    onPaidRef.current = onPaid;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let actions: ButtonActions | null = null;

    const script = document.createElement("script");
    const params = new URLSearchParams({
      "client-id": clientId,
      currency: "USD",
      intent: "capture",
      "enable-funding": "card",
    });
    script.src = `https://www.paypal.com/sdk/js?${params.toString()}`;
    script.async = true;

    let shownMessage: string | null = null;
    const fail = (message: string) => {
      if (!cancelled) setError(message);
    };

    script.addEventListener("error", () => fail("PayPal checkout couldn't load."));
    script.addEventListener("load", () => {
      if (cancelled) return;
      actions = readButtons(readProperty(window, "paypal"), {
        createOrder: async () => {
          try {
            const payload = await postJson(orderPath, getPayloadRef.current ? getPayloadRef.current() : JSON.parse(payloadKey));
            const parsed = orderResponse.safeParse(payload);
            if (!parsed.success) throw new PaymentError(null);
            return parsed.data.orderId;
          } catch (err) {
            // Shown in place of the generic message from onError below.
            if (err instanceof PaymentError && err.userMessage) shownMessage = err.userMessage;
            throw err;
          }
        },
        onApprove: async (data) => {
          const approved = approvedOrder.safeParse(data);
          if (!approved.success) {
            fail("Payment could not be confirmed.");
            return;
          }
          const payload = await postJson(capturePath, { orderId: approved.data.orderID });
          if (!captureResponse.safeParse(payload).success) {
            fail("Payment could not be confirmed.");
            return;
          }
          setError(null);
          // Captured on the server: this is a real sale. Value comes from the
          // order page; the transaction id keeps GA4 from counting it twice.
          trackEvent("purchase", { transaction_id: approved.data.orderID, currency: "USD", value: amount });
          onPaidRef.current?.();
          if (successHref) router.push(successHref);
          else router.refresh();
        },
        onError: () => {
          fail(shownMessage ?? "Payment couldn't finish. You have not been marked paid.");
          shownMessage = null;
        },
        onCancel: () => setError(null),
      });
      if (!actions) {
        fail("PayPal checkout couldn't load.");
        return;
      }
      void actions.render(host).catch(() => fail("PayPal checkout couldn't load."));
    });

    document.body.appendChild(script);
    return () => {
      cancelled = true;
      actions?.close();
      script.remove();
      host.replaceChildren();
    };
  }, [clientId, payloadKey, orderPath, capturePath, successHref, router, amount]);

  return (
    <div className="flex flex-col gap-3" role="region" aria-label="PayPal checkout">
      <p className="text-body-sm text-ink-muted">{note}</p>
      <div ref={hostRef} aria-label="PayPal" />
      {error ? (
        <p role="alert" className="text-body-sm text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
