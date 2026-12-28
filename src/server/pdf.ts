import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { MAX_FILE_BYTES, MAX_TEXT_CHARS, sanitizeText, missionDocumentSchema, type MissionDocument } from "@/domain/document-parser";
import { randomUUID } from "node:crypto";

export async function parsePdfBuffer(buffer: Uint8Array, fileName: string): Promise<MissionDocument> {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error("PDF exceeds the 1.5 MB limit.");
  }
  // Check PDF magic bytes before invoking parser.
  const magic = new TextDecoder().decode(buffer.slice(0, 5));
  if (magic !== "%PDF-") {
    throw new Error("File is not a valid PDF document.");
  }
  const pdf = await getDocumentProxy(buffer);
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  const combined = Array.isArray(text) ? text.join("\n\n") : String(text ?? "");
  const sanitized = sanitizeText(combined, MAX_TEXT_CHARS);
  if (!sanitized.text) {
    throw new Error("PDF contains no extractable text (scanned images require OCR).");
  }
  return missionDocumentSchema.parse({
    id: randomUUID(),
    name: fileName.slice(0, 120),
    kind: "pdf",
    byteSize: buffer.byteLength,
    text: sanitized.text,
    truncated: sanitized.truncated || totalPages > 40,
    sourceLabel: `${totalPages} page(s)`,
  });
}
