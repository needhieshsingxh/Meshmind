import type { NextRequest } from "next/server";
import { enforceOrigin, apiFailure, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";
import { translateVoice, voiceConfig, voiceMaxBytes, voiceMediaType } from "@/domain/voice";
import { resolveEffectiveGroq } from "@/server/provider-keys";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    enforceOrigin(req);
    const session = await requireSession(req);
    // Allow account-saved Groq key or server GROQ_API_KEY when voice is enabled.
    let cfg = voiceConfig(process.env);
    if (!cfg) {
      const resolved = await resolveEffectiveGroq(session.id);
      if (resolved) cfg = { apiKey: resolved.apiKey };
    }
    if (!cfg) throw new ApiError(503, "voice_not_enabled");

    const modeParam = req.nextUrl.searchParams.get("mode");
    const mode = modeParam === "transcribe" ? "transcribe" : "translate";
    const media = voiceMediaType(req.headers.get("content-type"));
    if (!media) throw new ApiError(415, "unsupported_audio");
    const declared = Number(req.headers.get("content-length") || 0);
    if (!Number.isFinite(declared) || declared > voiceMaxBytes || declared < 0) throw new ApiError(413, "audio_too_large");

    const reader = req.body?.getReader();
    if (!reader) throw new ApiError(400, "invalid_audio");
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > voiceMaxBytes) {
          await reader.cancel();
          throw new ApiError(413, "audio_too_large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!length) throw new ApiError(400, "invalid_audio");

    const windowAt = new Date(Math.floor(Date.now() / 3600000) * 3600000);
    await db().$transaction(async tx => {
      for (const [scope, max] of [["voice-global", 30], ["voice-" + session.id, 10]] as const) {
        const result = await tx.$queryRaw<{ counter: number }[]>`INSERT INTO "meshmind"."QuotaWindow" ("scope","windowAt","counter") VALUES (${scope},${windowAt},1) ON CONFLICT ("scope","windowAt") DO UPDATE SET "counter"="QuotaWindow"."counter"+1 WHERE "QuotaWindow"."counter"<${max} RETURNING "counter"`;
        if (!result.length) throw new ApiError(429, "voice_quota_reached");
      }
    });

    try {
      const text = await translateVoice(cfg, Buffer.concat(chunks), media.type, fetch, mode);
      return json({ text, mode });
    } catch (err) {
      throw new ApiError(
        err instanceof Error && err.message === "voice_quota_reached" ? 429 : 502,
        err instanceof Error && err.message === "voice_quota_reached" ? "voice_quota_reached" : "voice_provider_failed",
      );
    }
  } catch (error) {
    return apiFailure(error);
  }
}
