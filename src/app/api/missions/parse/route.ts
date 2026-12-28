import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { detectFileKind, MAX_FILE_BYTES, parseTextDocument } from "@/domain/document-parser";
import { parsePdfBuffer } from "@/server/pdf";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    await requireSession(request);

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      throw new ApiError(415, "multipart_required");
    }
    const declared = Number(request.headers.get("content-length") || 0);
    if (!Number.isFinite(declared) || declared > MAX_FILE_BYTES + 32_000 || declared < 0) {
      throw new ApiError(413, "file_too_large");
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "file_required");
    if (file.size === 0 || file.size > MAX_FILE_BYTES) throw new ApiError(413, "file_too_large");

    const kind = detectFileKind(file.name, file.type);
    if (!kind) {
      throw new ApiError(415, "unsupported_file_format");
    }

    if (kind === "pdf") {
      const buffer = new Uint8Array(await file.arrayBuffer());
      try {
        const doc = await parsePdfBuffer(buffer, file.name);
        return json({ document: doc }, 201);
      } catch (err) {
        return json({ error: "pdf_parse_failed", message: err instanceof Error ? err.message : "Could not extract PDF text." }, 400);
      }
    }

    const text = await file.text();
    try {
      const doc = parseTextDocument(randomUUID(), file.name, kind, text);
      return json({ document: doc }, 201);
    } catch (err) {
      return json({ error: "document_parse_failed", message: err instanceof Error ? err.message : "Could not parse document." }, 400);
    }
  } catch (error) {
    return apiFailure(error, "parse_document");
  }
}
