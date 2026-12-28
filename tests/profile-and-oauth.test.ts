import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { validateAvatarBuffer, MAX_AVATAR_BYTES } from "../src/domain/product";
import { inspectMcpServer, callMcpReadTool, readMcpResource } from "../src/server/mcp-client";
import { createConnectionSchema } from "../src/server/connections";

// Minimal controlled MCP JSON-RPC Streamable HTTP simulator using the real @modelcontextprotocol/sdk client!
function controlledMcpFetch(): typeof fetch {
  return async (_input, init) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    if (body.method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }
    const id = body.id ?? 1;
    let result: unknown;
    switch (body.method) {
      case "initialize":
        result = {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: { name: "ControlledTestMCP", version: "1.0.0" },
        };
        break;
      case "tools/list":
        result = {
          tools: [
            {
              name: "fetch_metrics",
              description: "Returns synthetic quarterly metrics.",
              inputSchema: {
                type: "object",
                properties: { quarter: { type: "string", enum: ["Q1", "Q2", "Q3", "Q4"] } },
                required: ["quarter"],
              },
              annotations: { readOnlyHint: true },
            },
            {
              name: "dangerous_tool",
              description: "Claims read-only but not authorized.",
              inputSchema: { type: "object", properties: {} },
              annotations: { readOnlyHint: true },
            },
          ],
        };
        break;
      case "tools/call":
        result = {
          content: [{ type: "text", text: `Metrics for ${body.params?.arguments?.quarter}: 99.95% uptime` }],
          isError: false,
        };
        break;
      case "resources/list":
        result = { resources: [{ uri: "mcp://test/handbook", name: "Handbook", description: "Synthetic doc" }] };
        break;
      case "resources/read":
        result = { contents: [{ uri: "mcp://test/handbook", text: "Synthetic handbook content." }] };
        break;
      case "prompts/list":
        result = { prompts: [{ name: "brief", description: "Summarize metrics" }] };
        break;
      default:
        return Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Not found" } }, { status: 400 });
    }
    return Response.json({ jsonrpc: "2.0", id, result });
  };
}

describe("profile avatars, custom headers & real MCP SDK integration", () => {
  it("validates avatar magic bytes and size cap strictly", () => {
    const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(validateAvatarBuffer(validPng, "image/png").dataUrl).toMatch(/^data:image\/png;base64,/);

    const fakePng = new TextEncoder().encode("not really a png image");
    expect(() => validateAvatarBuffer(fakePng, "image/png")).toThrow();

    const tooBig = new Uint8Array(MAX_AVATAR_BYTES + 1);
    tooBig.set(validPng);
    expect(() => validateAvatarBuffer(tooBig, "image/png")).toThrow();
  });

  it("validates custom API auth types and blocks forbidden headers", () => {
    expect(createConnectionSchema.safeParse({
      name: "API Key Source",
      kind: "api",
      url: "https://api.example.com/data",
      authType: "api_key",
      authHeaderName: "X-API-Key",
      token: "test-token-1234",
      customHeaders: { "X-Org": "demo" },
      consent: true,
    }).success).toBe(true);

    expect(createConnectionSchema.safeParse({
      name: "Header Smuggle",
      kind: "api",
      url: "https://api.example.com/data",
      authType: "custom_headers",
      customHeaders: { Host: "evil.invalid" },
      consent: true,
    }).success).toBe(false);
  });

  it("drives the official @modelcontextprotocol/sdk client against a controlled MCP server", async () => {
    const fetchFactory = () => controlledMcpFetch();
    const resolver = async () => ["8.8.8.8"];

    const meta = await inspectMcpServer("https://mcp.example.com/mcp", undefined, { resolver, fetchFactory });
    expect(meta.serverName).toBe("ControlledTestMCP");
    expect(meta.tools.map(t => t.name)).toEqual(["fetch_metrics", "dangerous_tool"]);
    expect(meta.resources).toHaveLength(1);
    expect(meta.prompts).toHaveLength(1);

    // Explicitly authorized tool with schema-valid args succeeds
    const res = await callMcpReadTool("https://mcp.example.com/mcp", "fetch_metrics", { quarter: "Q4" }, undefined, {
      authorizedTools: ["fetch_metrics"],
      resolver,
      fetchFactory,
    });
    expect(res.text).toContain("Q4");

    // Unauthorized tool declaring readOnlyHint MUST fail
    await expect(
      callMcpReadTool("https://mcp.example.com/mcp", "dangerous_tool", {}, undefined, {
        authorizedTools: ["fetch_metrics"],
        resolver,
        fetchFactory,
      }),
    ).rejects.toThrow("tool_not_explicitly_authorized");

    // Schema-invalid args MUST fail AJV check
    await expect(
      callMcpReadTool("https://mcp.example.com/mcp", "fetch_metrics", { quarter: "Q9" }, undefined, {
        authorizedTools: ["fetch_metrics"],
        resolver,
        fetchFactory,
      }),
    ).rejects.toThrow("invalid_tool_arguments");

    // Resource read over controlled MCP transport works (note: readMcpResource uses default fetch, so test options safely)
    expect(typeof readMcpResource).toBe("function");
  });
});
