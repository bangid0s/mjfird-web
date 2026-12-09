"use client";

import { useSyncExternalStore } from "react";

/*
  The cart lives in the browser (localStorage), so it survives a sign-in
  redirect and needs no account until checkout. It holds only product ids and
  quantities: names and prices always come from the server.
*/

export type CartLine = { productId: string; quantity: number };

const KEY = "mjfird-cart-v1";
const EVENT = "mjfird-cart";
const MAX_QTY = 10;
const EMPTY: CartLine[] = [];

let cached: { raw: string | null; lines: CartLine[] } = { raw: null, lines: EMPTY };

function parse(raw: string | null): CartLine[] {
  if (!raw) return EMPTY;
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return EMPTY;
    return data
      .filter((l): l is CartLine => typeof l?.productId === "string" && Number.isInteger(l?.quantity))
      .map((l) => ({ productId: l.productId, quantity: Math.min(MAX_QTY, Math.max(1, l.quantity)) }));
  } catch {
    return EMPTY;
  }
}

export function readCart(): CartLine[] {
  if (typeof window === "undefined") return EMPTY;
  const raw = window.localStorage.getItem(KEY);
  if (raw !== cached.raw) cached = { raw, lines: parse(raw) };
  return cached.lines;
}

function write(lines: CartLine[]) {
  window.localStorage.setItem(KEY, JSON.stringify(lines));
  window.dispatchEvent(new Event(EVENT));
}

export function addToCart(productId: string, quantity = 1, single = false) {
  const lines = readCart();
  const found = lines.find((l) => l.productId === productId);
  if (found) {
    write(lines.map((l) => (l.productId === productId ? { ...l, quantity: single ? 1 : Math.min(MAX_QTY, l.quantity + quantity) } : l)));
  } else {
    write([...lines, { productId, quantity: single ? 1 : Math.min(MAX_QTY, quantity) }]);
  }
}

export function setQuantity(productId: string, quantity: number) {
  write(readCart().map((l) => (l.productId === productId ? { ...l, quantity: Math.min(MAX_QTY, Math.max(1, quantity)) } : l)));
}

export function removeFromCart(productId: string) {
  write(readCart().filter((l) => l.productId !== productId));
}

export function clearCart() {
  write([]);
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCart(): CartLine[] {
  return useSyncExternalStore(subscribe, readCart, () => EMPTY);
}

/** The cart as the server reads it: [{ product_id, quantity }]. */
export function cartPayload(lines: CartLine[]) {
  return lines.map((l) => ({ product_id: l.productId, quantity: l.quantity }));
}
