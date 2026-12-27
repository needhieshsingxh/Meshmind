import type { NextRequest } from "next/server";
import { apiFailure, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { listAgents } from "@/server/runs";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try { const { id } = await requireSession(request); return json({ agents: await listAgents(id) }); }
  catch (error) { return apiFailure(error); }
}
