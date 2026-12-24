import { z } from "zod";

/*
  A small, dependency-free MCP server over "Streamable HTTP" in stateless
  mode: every POST carries one JSON-RPC message (or a batch) and gets a plain
  JSON reply. No sessions, no SSE stream — enough for Claude's connectors and
  cheap on Vercel functions.
*/

export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SERVER_INFO = { name: "mjfird-admin", version: "1.1.0" };

export type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

export type Tool<S extends z.ZodType = z.ZodType> = {
  name: string;
  title: string;
  description: string;
  input: S;
  /** true = changes data on the site. Shown to the client as a non-read-only hint. */
  writes?: boolean;
  /** true = the client hears about it and it can't be taken back. Shown as a destructive, open-world hint so Claude asks first. */
  contactsClient?: boolean;
  run: (args: z.infer<S>) => Promise<unknown>;
};

export function defineTool<S extends z.ZodType>(tool: Tool<S>): Tool {
  return tool as unknown as Tool;
}

type JsonRpcId = string | number | null;
type JsonRpcRequest = { jsonrpc: "2.0"; id?: JsonRpcId; method: string; params?: Record<string, unknown> };
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

/** Thrown by a tool for a problem the caller can fix (bad slug, not found …). */
export class ToolError extends Error {}

function ok(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}
function fail(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function describe(tool: Tool) {
  const schema = z.toJSONSchema(tool.input, { io: "input" }) as Record<string, unknown>;
  delete schema.$schema;
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: schema,
    annotations: {
      title: tool.title,
      readOnlyHint: !tool.writes,
      destructiveHint: tool.contactsClient === true,
      idempotentHint: !tool.contactsClient,
      openWorldHint: tool.contactsClient === true,
    },
  };
}

async function callTool(tools: Tool[], params: Record<string, unknown> | undefined): Promise<ToolResult> {
  const tool = tools.find((t) => t.name === params?.name);
  if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${String(params?.name)}` }], isError: true };
  const parsed = tool.input.safeParse(params?.arguments ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return { content: [{ type: "text", text: `Invalid arguments — ${issues}` }], isError: true };
  }
  try {
    const out = await tool.run(parsed.data);
    return { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out, null, 2) }] };
  } catch (err) {
    const message = err instanceof ToolError ? err.message : "The site couldn't complete that. Check the Vercel logs.";
    if (!(err instanceof ToolError)) console.error(`mcp tool ${tool.name}`, err);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}

const INSTRUCTIONS =
  "Private admin tools for mjfird.com (M.J Fird's commission and shop site). " +
  "Prices are USD. Order refs: commissions start at 1001, shop orders at 5001. " +
  "Accepting, declining, delivering or completing an order emails the client at once and can't be undone: " +
  "show Fird the order, the price and the note first, and only call those tools after he says yes to that exact step. " +
  "Marking paid, cancelling, refunds, uploading files and messaging clients are done in mjfird.com/admin, not here.";

async function handleOne(tools: Tool[], msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      const version = (PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : PROTOCOL_VERSIONS[0];
      return ok(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: tools.map(describe) });
    case "tools/call":
      return ok(id, await callTool(tools, msg.params));
    default:
      if (isNotification) return null; // notifications/initialized, cancelled …
      return fail(id, -32601, `Method not found: ${msg.method}`);
  }
}

/** Returns the reply body, or null when the message(s) needed no reply (HTTP 202). */
export async function handleRpc(tools: Tool[], body: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  const valid = (m: unknown): m is JsonRpcRequest =>
    !!m && typeof m === "object" && (m as JsonRpcRequest).jsonrpc === "2.0" && typeof (m as JsonRpcRequest).method === "string";

  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.map((m) => (valid(m) ? handleOne(tools, m) : fail(null, -32600, "Invalid request"))))).filter(
      (r): r is JsonRpcResponse => r !== null,
    );
    return replies.length ? replies : null;
  }
  if (!valid(body)) return fail(null, -32600, "Invalid request");
  return handleOne(tools, body);
}
