import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { ApiError, configuredOrigin } from "./config";
import { storageDiagnostic } from "@/domain/diagnostics";
import { isSameOrigin } from "@/domain/session-security";

export const SESSION_COOKIE = "meshmind_session";

export function cookieSecure() {
  const origin = configuredOrigin();
  if (origin) return origin.startsWith("https://");
  return process.env.NODE_ENV === "production";
}

export function setSessionCookie(response: NextResponse, token: string, expiresAt: Date) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function enforceOrigin(request: NextRequest) {
  if (!configuredOrigin()) throw new ApiError(503, "backend_not_configured", [{ variable: "APP_ORIGIN", message: "Set the exact application origin." }]);
  if (!isSameOrigin(request.headers.get("origin"), configuredOrigin())) throw new ApiError(403, "origin_denied");
}

export async function readJson(request: NextRequest, maxBytes = 2048): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "json_required");
  const declared = Number(request.headers.get("content-length") || 0);
  if (!Number.isFinite(declared) || declared > maxBytes || declared < 0) throw new ApiError(413, "payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_json");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new ApiError(413, "payload_too_large");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "invalid_json");
  } finally { reader.releaseLock(); }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store, private" } });
}

export function apiFailure(error: unknown, operation = "request") {
  if (error instanceof ApiError) {
    return json({
      error: error.code,
      ...(process.env.NODE_ENV === "development" && error.configIssues ? { configIssues: error.configIssues } : {}),
    }, error.status);
  }
  const diagnostic = storageDiagnostic(error);
  console.error("Meshmind API:", operation, diagnostic.codes.join(",") || "unclassified", diagnostic.timeout ? "timeout" : "");
  return diagnostic.connection ? json({ error: "storage_unavailable" }, 503) : json({ error: "server_error" }, 500);
}
