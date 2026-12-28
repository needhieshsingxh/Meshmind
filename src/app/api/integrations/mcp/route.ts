import type { NextRequest } from "next/server";
import { z } from "zod";
import { mcpInput, MCP_VERSION, MCP_TOOL } from "@/domain/integrations";
import { attendanceFixture } from "@/fixtures/attendance";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";

export const runtime = "nodejs";

const genericJsonRpc = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string().min(1).max(64), z.number().int()]).optional(),
  method: z.enum(["initialize", "notifications/initialized", "tools/list", "tools/call", "resources/list", "resources/read", "prompts/list"]),
  params: z.record(z.string(), z.unknown()).optional(),
}).strict();

const builtInResources = [
  {
    uri: "meshmind://synthetic/attendance-v1",
    name: "Synthetic attendance sample",
    description: "Read-only synthetic 8-row attendance fixture (no real personal records).",
    mimeType: "application/json",
  },
];

const builtInPrompts = [
  {
    name: "summarize_mission",
    description: "Structured summary template grounded in verified mission evidence.",
  },
  {
    name: "audit_data_quality",
    description: "Data quality audit checklist for tabular CSV/JSON datasets.",
  },
];

// Bounded built-in JSON-RPC MCP endpoint supporting both standard MCP lifecycle
// methods and the existing 2026-07-28 header-validated synthetic fixture contract.
export async function POST(req: NextRequest) {
  try {
    enforceOrigin(req);
    await requireSession(req);
    const body = await readJson(req, 4096);

    const legacy = mcpInput.safeParse(body);
    if (legacy.success) {
      const { id, method } = legacy.data;
      if (req.headers.get("MCP-Protocol-Version") !== MCP_VERSION || req.headers.get("Mcp-Method") !== method) {
        return json({ jsonrpc: "2.0", id, error: { code: -32600, message: "MCP headers do not match this request." } }, 400);
      }
      const _meta = { "io.modelcontextprotocol/serverInfo": { name: "Meshmind built-in MCP", version: "1.0.0" } };
      return json({
        jsonrpc: "2.0",
        id,
        result: method === "tools/list"
          ? {
              _meta,
              tools: [
                {
                  name: MCP_TOOL,
                  description: "Retrieve synthetic attendance sample rows (optional template).",
                  inputSchema: { type: "object", properties: {}, additionalProperties: false },
                  annotations: { readOnlyHint: true },
                },
              ],
            }
          : {
              _meta,
              content: [{ type: "text", text: JSON.stringify(attendanceFixture) }],
              structuredContent: { synthetic: true, rows: attendanceFixture },
              isError: false,
            },
      });
    }

    const rpc = genericJsonRpc.safeParse(body);
    if (!rpc.success) {
      return json({ jsonrpc: "2.0", id: null, error: { code: -32602, message: "Unsupported MCP method or invalid tool arguments." } }, 400);
    }

    const { id = null, method, params } = rpc.data;
    if (method === "notifications/initialized") {
      return new Response(null, { status: 202, headers: { "Cache-Control": "no-store, private" } });
    }
    if (method === "initialize") {
      return json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: { name: "Meshmind Built-in MCP", version: "1.0.0" },
        },
      });
    }
    if (method === "tools/list") {
      return json({
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: MCP_TOOL,
              description: "Retrieve synthetic attendance sample rows (read-only template).",
              inputSchema: { type: "object", properties: {}, additionalProperties: false },
              annotations: { readOnlyHint: true },
            },
          ],
        },
      });
    }
    if (method === "tools/call") {
      if (params?.name !== MCP_TOOL) {
        return json({ jsonrpc: "2.0", id, error: { code: -32602, message: "Only the built-in read-only sample tool is allowed." } }, 400);
      }
      return json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(attendanceFixture) }],
          structuredContent: { synthetic: true, rows: attendanceFixture },
          isError: false,
        },
      });
    }
    if (method === "resources/list") {
      return json({ jsonrpc: "2.0", id, result: { resources: builtInResources } });
    }
    if (method === "resources/read") {
      if (params?.uri !== builtInResources[0].uri) {
        return json({ jsonrpc: "2.0", id, error: { code: -32002, message: "Resource not found." } }, 404);
      }
      return json({
        jsonrpc: "2.0",
        id,
        result: {
          contents: [{ uri: builtInResources[0].uri, mimeType: "application/json", text: JSON.stringify(attendanceFixture, null, 2) }],
        },
      });
    }
    if (method === "prompts/list") {
      return json({ jsonrpc: "2.0", id, result: { prompts: builtInPrompts } });
    }
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not implemented." } }, 400);
  } catch (error) {
    return apiFailure(error);
  }
}
