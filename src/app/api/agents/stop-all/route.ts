import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const schema = z.object({ stopped: z.boolean() }).strict();

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = schema.safeParse(await readJson(request, 256));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    await db().demoAccount.updateMany({
      where: { sessionId },
      data: { stopAllAgents: parsed.data.stopped },
    });

    let cancelledRuns = 0;
    if (parsed.data.stopped) {
      const res = await db().run.updateMany({
        where: { sessionId, state: { in: ["QUEUED", "DISCOVERING", "ANALYZING", "VERIFYING"] } },
        data: { state: "CANCELLED", cancelledAt: new Date(), leaseId: null, leaseUntil: null, pausedAt: null, version: { increment: 1 } },
      });
      cancelledRuns = res.count;
      await db().networkDelegation.updateMany({
        where: { callerSessionId: sessionId, status: "pending" },
        data: { status: "cancelled", decision: "stopped_all_agents", reputationDelta: 0 },
      });
    }

    return json({ stopAllAgents: parsed.data.stopped, cancelledRuns });
  } catch (error) {
    return apiFailure(error, "stop_all_agents");
  }
}
