import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";
import { createAuthorizedNotionPage } from "@/server/connector-actions";
import type { InlineApproval } from "@/server/chat-engine";

export const runtime = "nodejs";

const decisionSchema = z.object({
  messageId: z.uuid(),
  decision: z.enum(["approve", "reject"]),
  parentPageId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
}).strict();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id: conversationId } = await params;
    const parsed = decisionSchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    const msg = await db().message.findFirst({
      where: { id: parsed.data.messageId, conversationId, sessionId },
    });
    if (!msg || !msg.approval) throw new ApiError(404, "approval_not_found");

    const current = msg.approval as unknown as InlineApproval;
    if (current.status !== "pending") {
      throw new ApiError(409, "approval_already_decided");
    }

    if (parsed.data.decision === "reject") {
      const updatedApproval: InlineApproval = { ...current, status: "rejected" };
      const updated = await db().message.update({
        where: { id: msg.id },
        data: { approval: updatedApproval as unknown as object },
      });
      return json({ message: updated, approval: updatedApproval });
    }

    if (current.action === "notion_create_page") {
      const result = await createAuthorizedNotionPage({
        sessionId,
        title: current.title,
        markdownContent: current.content,
        parentPageId: parsed.data.parentPageId,
      });
      const updatedApproval: InlineApproval = result.ok
        ? { ...current, status: "executed", resultUrl: result.url }
        : { ...current, status: "failed", error: result.message };
      const updated = await db().message.update({
        where: { id: msg.id },
        data: { approval: updatedApproval as unknown as object },
      });
      return json({ message: updated, approval: updatedApproval, ...(result.ok ? {} : { error: result.message }) });
    }

    throw new ApiError(400, "unsupported_approval_action");
  } catch (error) {
    return apiFailure(error, "chat_approval");
  }
}
