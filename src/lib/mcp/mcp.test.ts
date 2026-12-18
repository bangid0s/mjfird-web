import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { defineTool, handleRpc, ToolError } from "./protocol";
import { keyMatches, bearerOf, MIN_KEY_LENGTH } from "./auth";
import { jakartaMonthStart } from "./tools";

const echo = defineTool({
  name: "echo",
  title: "Echo",
  description: "Echoes",
  input: z.object({ text: z.string().min(1) }),
  run: async ({ text }) => ({ text }),
});
const broken = defineTool({
  name: "broken",
  title: "Broken",
  description: "Fails",
  writes: true,
  input: z.object({}),
  run: async () => {
    throw new ToolError("No such thing.");
  },
});
const tools = [echo, broken];

test("initialize negotiates a known protocol version", async () => {
  const r = (await handleRpc(tools, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } })) as {
    result: { protocolVersion: string; capabilities: { tools: object } };
  };
  assert.equal(r.result.protocolVersion, "2025-03-26");
  assert.ok(r.result.capabilities.tools);
  const r2 = (await handleRpc(tools, { jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })) as {
    result: { protocolVersion: string };
  };
  assert.equal(r2.result.protocolVersion, "2025-06-18");
});

test("notifications get no reply", async () => {
  assert.equal(await handleRpc(tools, { jsonrpc: "2.0", method: "notifications/initialized" }), null);
});

test("tools/list returns JSON schemas and read-only hints", async () => {
  const r = (await handleRpc(tools, { jsonrpc: "2.0", id: 3, method: "tools/list" })) as {
    result: { tools: { name: string; inputSchema: { type: string; properties: object }; annotations: { readOnlyHint: boolean } }[] };
  };
  const [e, b] = r.result.tools;
  assert.equal(e.inputSchema.type, "object");
  assert.ok("text" in e.inputSchema.properties);
  assert.equal(e.annotations.readOnlyHint, true);
  assert.equal(b.annotations.readOnlyHint, false);
});

test("tools/call validates arguments and reports tool errors", async () => {
  const good = (await handleRpc(tools, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "echo", arguments: { text: "hi" } } })) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  assert.deepEqual(JSON.parse(good.result.content[0].text), { text: "hi" });
  assert.equal(good.result.isError, undefined);

  const bad = (await handleRpc(tools, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "echo", arguments: {} } })) as {
    result: { isError: boolean };
  };
  assert.equal(bad.result.isError, true);

  const failed = (await handleRpc(tools, { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "broken" } })) as {
    result: { content: { text: string }[]; isError: boolean };
  };
  assert.equal(failed.result.isError, true);
  assert.equal(failed.result.content[0].text, "No such thing.");
});

test("unknown methods and invalid messages are JSON-RPC errors", async () => {
  const r = (await handleRpc(tools, { jsonrpc: "2.0", id: 7, method: "resources/list" })) as { error: { code: number } };
  assert.equal(r.error.code, -32601);
  const bad = (await handleRpc(tools, { nope: true })) as { error: { code: number } };
  assert.equal(bad.error.code, -32600);
});

test("batches drop notification replies", async () => {
  const r = (await handleRpc(tools, [
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 8, method: "ping" },
  ])) as unknown[];
  assert.equal(r.length, 1);
});

test("key check needs the exact, long enough key", () => {
  const key = "k".repeat(MIN_KEY_LENGTH);
  assert.equal(keyMatches(key, key), true);
  assert.equal(keyMatches(key + "x", key), false);
  assert.equal(keyMatches("", key), false);
  assert.equal(keyMatches(null, key), false);
  assert.equal(keyMatches("short", "short"), false, "a short configured key disables the route");
  assert.equal(keyMatches(key, undefined), false);
  assert.equal(bearerOf("Bearer abc "), "abc");
  assert.equal(bearerOf("Basic abc"), null);
});

test("month boundaries follow Asia/Jakarta", () => {
  // 1 Dec 2026 02:00 in Jakarta is still 30 Nov in UTC.
  const now = new Date("2026-11-30T19:00:00Z");
  assert.equal(jakartaMonthStart(now), "2026-11-30T17:00:00.000Z");
  assert.equal(jakartaMonthStart(now, -1), "2026-10-31T17:00:00.000Z");
  assert.equal(jakartaMonthStart(new Date("2027-01-15T00:00:00Z"), -1), "2026-11-30T17:00:00.000Z");
});
