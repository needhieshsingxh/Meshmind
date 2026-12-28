import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { runFixture } from "@/domain/fixture-run";

export const runtime = "nodejs";

const attackSchema = z.object({
  scenario: z.enum(["impersonation", "fake-reviews", "bad-work"]),
}).strict();

/**
 * Authenticated in-product Attack Lab endpoint.
 * Executes the exact production discovery, Ed25519 signature, replay-nonce,
 * independent verification, and reputation policy functions against isolated
 * synthetic fixtures so user workspace agents and scores are never polluted.
 */
export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    await requireSession(request);
    const parsed = attackSchema.safeParse(await readJson(request, 1024));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const result = runFixture(parsed.data.scenario);
    return json({ attack: result, isolated: true, note: "Executed using production trust & verification policies against isolated synthetic actors; your real agent scores were not modified." });
  } catch (error) {
    return apiFailure(error, "attack_lab");
  }
}
