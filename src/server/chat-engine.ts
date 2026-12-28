import "server-only";
import { z } from "zod";
import { db } from "./db";
import { ensurePlatformAgents } from "./platform-seed";
import { chatWithFallback, type FallbackEvent } from "./ai-router";
import { searchTavily } from "./tavily";
import { executeAuthorizedConnectionRead } from "./connections";
import { detectRequestedProviders } from "@/domain/mission-engine";
import { ALL_CAPABILITIES, ALL_PERMISSIONS, type Capability, type Permission } from "@/domain/discovery";
import { AI_PROVIDER_ORDER } from "@/domain/ai-providers";

export type ActivityStep = {
  agentSlug: string;
  agentName: string;
  role: string;
  accentColor: string;
  status: "discovered" | "assigned" | "running" | "waiting_for_approval" | "completed" | "failed" | "cancelled";
  reason: string;
  provider?: string;
  model?: string;
  durationMs?: number;
  summary: string;
  fallbacks?: FallbackEvent[];
};

export type ChatCitation = {
  title: string;
  url: string;
  snippet?: string;
  verified: boolean;
};

export type ChatArtifact = {
  id: string;
  title: string;
  kind: "report" | "document" | "code" | "plan" | "table";
  content: string;
};

export type InlineApproval = {
  id: string;
  action: "notion_create_page" | "publish_post";
  agentName: string;
  target: string;
  title: string;
  content: string;
  status: "pending" | "approved" | "rejected" | "executed" | "failed";
  resultUrl?: string;
  error?: string;
};

export type PendingAuthConnection = {
  id: string;
  name: string;
  provider: string;
  reason: "unauthorized_for_missions" | "disabled";
};

function isRetryOrFollowUp(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^(?:retry|try again|run again|check again|re-?run|do it again|again|continue|go ahead|yes|ok|okay|please retry)\b[.!?]*$/i.test(t)) {
    return true;
  }
  return t.length <= 64 && /\b(?:retry|try again|again|same|those|them|that file|that doc|that page|these files|summarize it|summarize them)\b/i.test(t);
}

/**
 * Resolves effective query objective and target connector providers across the
 * current message AND recent user messages in the same conversation so follow-ups
 * like "retry" or "summarize those files" retain tool context cleanly.
 */
export function resolveEffectiveToolContext(
  currentMessage: string,
  priorUserMessages: string[],
): {
  effectiveQuery: string;
  requestedProviders: ReturnType<typeof detectRequestedProviders>;
  recoveredFromHistory: boolean;
} {
  const directProviders = detectRequestedProviders(currentMessage);
  const pureRetry = /^(?:retry|try again|run again|check again|re-?run|do it again|again|please retry)\b[.!?]*$/i.test(currentMessage.trim());
  const followUp = isRetryOrFollowUp(currentMessage);

  if (directProviders.length > 0 && !pureRetry) {
    return { effectiveQuery: currentMessage, requestedProviders: directProviders, recoveredFromHistory: false };
  }

  let effectiveQuery = currentMessage;
  let recoveredProviders = directProviders;
  let recoveredFromHistory = false;

  if (followUp || pureRetry) {
    for (const prev of priorUserMessages) {
      if (!prev.trim()) continue;
      if (/^(?:retry|try again|run again|check again|re-?run|do it again|again|please retry)\b[.!?]*$/i.test(prev.trim())) {
        continue;
      }
      if (pureRetry && effectiveQuery === currentMessage) {
        effectiveQuery = prev;
        recoveredFromHistory = true;
      }
      if (recoveredProviders.length === 0) {
        const prevProviders = detectRequestedProviders(prev);
        if (prevProviders.length > 0) {
          recoveredProviders = prevProviders;
          recoveredFromHistory = true;
          if (effectiveQuery === currentMessage && pureRetry) effectiveQuery = prev;
        }
      }
      if (recoveredProviders.length > 0 && (!pureRetry || effectiveQuery !== currentMessage)) break;
    }
  }

  return { effectiveQuery, requestedProviders: recoveredProviders, recoveredFromHistory };
}

function formatConnectorError(providerName: string, err: unknown): string {
  const code = (err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string")
    ? (err as { code: string }).code
    : err instanceof Error
      ? err.message
      : "remote_error";
  if (code === "remote_auth_rejected") {
    return `${providerName} rejected authentication (token expired or revoked). Reconnect ${providerName} in Connections and retry.`;
  }
  if (code === "connection_not_authorized") {
    return `${providerName} is not authorized for chat/missions yet. Authorize it in Active sources or Connections and retry.`;
  }
  if (code === "connection_disabled") {
    return `${providerName} is currently disabled. Re-enable it in Connections and retry.`;
  }
  if (code === "connection_rate_limited" || code === "rate_limit_exceeded") {
    return `${providerName} rate limit reached temporarily. Wait a moment and retry.`;
  }
  return `${providerName} read failed (${code.replaceAll("_", " ")}). Check the connection in Connections and retry.`;
}

function providerDisplayName(provider: string): string {
  switch (provider) {
    case "google_drive": return "Google Drive";
    case "gmail": return "Gmail";
    case "notion": return "Notion";
    case "github": return "GitHub";
    case "slack": return "Slack";
    case "custom_mcp": return "MCP server";
    case "custom_rest": return "REST API";
    default: return provider;
  }
}

function needsResearch(text: string): boolean {
  return /\b(?:research|current|latest|2025|2026|market|competitors?|pricing|news|tools|free ai|lawyers?|saas idea|search|look up)\b/i.test(text);
}

function needsNotionWrite(text: string): boolean {
  return /\b(?:save|write|export|create|add|put)\b.{0,50}\bnotion\b/i.test(text);
}

function isComplexTask(text: string, mode: "auto" | "team", hasAttachments: boolean, hasConnections: boolean): boolean {
  if (mode === "team") return true;
  if (hasAttachments || hasConnections) return true;
  if (text.length >= 90) return true;
  return /\b(?:research|plan|build|roadmap|analyze|analyse|compare|audit|review|report|saas|architecture|security|design|checklist|strategy|save to notion)\b/i.test(text);
}

function selectDynamicTeam(
  objective: string,
  available: Array<{ id: string; slug: string; name: string; roleTitle: string | null; accentColor: string | null; capabilities: string[]; instructions: string | null; preferredProvider: string | null; model: string | null; enabled: boolean; category: string }>,
  manualIds: readonly string[],
) {
  const enabled = available.filter(a => a.enabled);
  const pick = (slug: string) => enabled.find(a => a.slug === slug);
  const selected: typeof enabled = [];

  for (const id of manualIds) {
    const m = enabled.find(a => a.id === id);
    if (m && !selected.some(s => s.id === m.id)) selected.push(m);
  }

  const pushSlug = (slug: string) => {
    const found = pick(slug);
    if (found && !selected.some(s => s.id === found.id) && selected.length < 5) selected.push(found);
  };

  if (selected.length === 0) pushSlug("atlas");
  if (needsResearch(objective)) pushSlug("scout");
  if (/\b(?:market|business|saas|competitor|pricing|startup|lawyer|idea|feasibility)\b/i.test(objective)) pushSlug("nova");
  if (/\b(?:code|build|app|api|software|architecture|debug|week|roadmap|stack|next|react|python)\b/i.test(objective)) pushSlug("forge");
  if (/\b(?:csv|json|data|metric|stat|number|table|quality|outlier)\b/i.test(objective)) pushSlug("kepler");
  if (/\b(?:ui|ux|design|layout|accessibility|mobile)\b/i.test(objective)) pushSlug("pixel");
  if (/\b(?:security|risk|threat|attack|auth|privacy|permission|compliance)\b/i.test(objective)) pushSlug("sentinel");
  if (/\b(?:math|calculate|probability|economics|budget|formula)\b/i.test(objective)) pushSlug("logic");
  if (/\b(?:notion|drive|gmail|github|slack|mcp|connector|save)\b/i.test(objective)) pushSlug("nexus");
  if (/\b(?:report|document|write|summary|brief|roadmap|proposal)\b/i.test(objective)) pushSlug("scribe");
  pushSlug("veritas");
  if (selected.length < 3) pushSlug("echo");
  if (selected.length < 3 && enabled[0]) {
    for (const fallback of enabled) {
      if (!selected.some(s => s.id === fallback.id)) selected.push(fallback);
      if (selected.length >= 3) break;
    }
  }
  return selected;
}

export async function runChatTurn(params: {
  sessionId: string;
  conversationId: string;
  message: string;
  mode: "auto" | "team";
  selectedAgentIds: string[];
  selectedConnectionIds: string[];
  attachmentSummary?: string;
}) {
  await ensurePlatformAgents(params.sessionId);

  const account = await db().demoAccount.findUnique({
    where: { sessionId: params.sessionId },
    select: { stopAllAgents: true, freeOnlyMode: true, preferredProvider: true },
  });
  if (account?.stopAllAgents) {
    return {
      ok: false as const,
      error: "agents_stopped",
      message: "All agents are currently stopped via the Stop All Agents control. Re-enable execution in Settings or the sidebar banner to continue.",
    };
  }

  const freeOnly = account?.freeOnlyMode ?? true;
  const userMsg = await db().message.create({
    data: {
      conversationId: params.conversationId,
      sessionId: params.sessionId,
      role: "user",
      authorType: "human",
      content: params.message.trim().slice(0, 4000),
      ...(params.attachmentSummary ? { attachments: { summary: params.attachmentSummary } } : {}),
    },
  });

  // Persist explicit connection selections on the conversation for follow-ups.
  const msgCount = await db().message.count({ where: { conversationId: params.conversationId } });
  const convUpdateData: { title?: string; updatedAt: Date; selectedConnectionIds?: string[] } = { updatedAt: new Date() };
  if (msgCount <= 1) {
    convUpdateData.title = params.message.trim().slice(0, 72) || "Conversation";
  }
  if (params.selectedConnectionIds.length > 0) {
    convUpdateData.selectedConnectionIds = [...new Set(params.selectedConnectionIds)].slice(0, 5);
  }
  await db().conversation.update({
    where: { id: params.conversationId },
    data: convUpdateData,
  });

  // Pull recent conversation context + active memories + ALL session connections (so unauthorized/disabled ones are reported honestly!).
  const [recentMessages, memories, localAgents, allConnections] = await Promise.all([
    db().message.findMany({
      where: { conversationId: params.conversationId },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    db().agentMemory.findMany({
      where: { sessionId: params.sessionId, enabled: true },
      orderBy: { updatedAt: "desc" },
      take: 12,
      select: { scope: true, key: true, value: true },
    }),
    db().agent.findMany({
      where: { sessionId: params.sessionId, enabled: true, lifecycle: { not: "archived" } },
      select: {
        id: true, slug: true, name: true, roleTitle: true, accentColor: true,
        capabilities: true, instructions: true, preferredProvider: true, model: true,
        enabled: true, category: true, memoryEnabled: true,
      },
    }),
    db().connection.findMany({
      where: { sessionId: params.sessionId },
      select: { id: true, provider: true, name: true, enabled: true, authorizedForMissions: true, status: true, lastStatus: true },
    }),
  ]);

  const authorizedConnections = allConnections.filter(c => c.enabled && c.authorizedForMissions);
  const priorUserMessages = recentMessages
    .slice(1)
    .filter(m => m.role === "user")
    .map(m => m.content);

  const { effectiveQuery, requestedProviders, recoveredFromHistory } = resolveEffectiveToolContext(
    params.message,
    priorUserMessages,
  );

  const historyContext = [...recentMessages]
    .reverse()
    .slice(0, -1)
    .map(m => ({ role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant", content: m.content.slice(0, 1200) }));

  const memoryBlock = memories.length
    ? `\n\nAuthorized workspace memory:\n${memories.map(m => `- [${m.scope}] ${m.key}: ${m.value.slice(0, 240)}`).join("\n")}`
    : "";

  const activity: ActivityStep[] = [];
  const citations: ChatCitation[] = [];
  const artifacts: ChatArtifact[] = [];
  const pendingAuthConnections: PendingAuthConnection[] = [];
  const toolFailures: string[] = [];
  let approval: InlineApproval | null = null;
  let contextData = "";

  // Resolve target connections from explicit selection OR detected/inherited providers.
  const targetConnIds: string[] = [];
  if (params.selectedConnectionIds.length > 0) {
    for (const cid of params.selectedConnectionIds) {
      const conn = allConnections.find(c => c.id === cid);
      if (!conn) continue;
      if (!conn.enabled) {
        const msg = `${conn.name} is disabled. Re-enable it in Connections and retry.`;
        toolFailures.push(msg);
        activity.push({ agentSlug: "nexus", agentName: "Nexus", role: "Application Integrations", accentColor: "#47B5B8", status: "failed", reason: "connection_disabled", summary: msg });
      } else if (!conn.authorizedForMissions) {
        const msg = `${conn.name} is connected, but mission access is turned off. Click "Authorize & retry" below (or enable mission access in Connections).`;
        pendingAuthConnections.push({ id: conn.id, name: conn.name, provider: conn.provider, reason: "unauthorized_for_missions" });
        toolFailures.push(msg);
        activity.push({ agentSlug: "nexus", agentName: "Nexus", role: "Application Integrations", accentColor: "#47B5B8", status: "waiting_for_approval", reason: "mission_access_off", summary: msg });
      } else if (!targetConnIds.includes(conn.id)) {
        targetConnIds.push(conn.id);
      }
    }
  } else if (requestedProviders.length > 0) {
    for (const prov of requestedProviders) {
      const authMatches = authorizedConnections.filter(c => c.provider === prov);
      if (authMatches.length > 0) {
        for (const m of authMatches) {
          if (!targetConnIds.includes(m.id)) targetConnIds.push(m.id);
        }
        continue;
      }
      const unauthMatch = allConnections.find(c => c.provider === prov && c.enabled && !c.authorizedForMissions);
      if (unauthMatch) {
        const msg = `${unauthMatch.name} is connected, but chat & mission access is currently off. Click "Authorize & retry" below (or toggle "Authorize for missions" in Connections).`;
        pendingAuthConnections.push({ id: unauthMatch.id, name: unauthMatch.name, provider: unauthMatch.provider, reason: "unauthorized_for_missions" });
        toolFailures.push(msg);
        activity.push({ agentSlug: "nexus", agentName: "Nexus", role: "Application Integrations", accentColor: "#47B5B8", status: "waiting_for_approval", reason: "mission_access_off", summary: msg });
        continue;
      }
      const disabledMatch = allConnections.find(c => c.provider === prov && !c.enabled);
      if (disabledMatch) {
        const msg = `${disabledMatch.name} is currently disabled/disconnected. Reconnect it in Connections and retry.`;
        pendingAuthConnections.push({ id: disabledMatch.id, name: disabledMatch.name, provider: disabledMatch.provider, reason: "disabled" });
        toolFailures.push(msg);
        activity.push({ agentSlug: "nexus", agentName: "Nexus", role: "Application Integrations", accentColor: "#47B5B8", status: "failed", reason: "connection_disabled", summary: msg });
        continue;
      }
      const label = providerDisplayName(prov);
      const msg = `${label} is not connected yet. Connect ${label} in the Connections tab, then retry.`;
      toolFailures.push(msg);
      activity.push({ agentSlug: "nexus", agentName: "Nexus", role: "Application Integrations", accentColor: "#47B5B8", status: "failed", reason: "connection_missing", summary: msg });
    }
  }

  if (targetConnIds.length > 0) {
    const reads = await Promise.allSettled(
      targetConnIds.slice(0, 3).map(cid =>
        executeAuthorizedConnectionRead(params.sessionId, cid, targetConnIds, { objectiveQuery: effectiveQuery }),
      ),
    );
    reads.forEach((r, idx) => {
      const connId = targetConnIds[idx];
      const connMeta = allConnections.find(c => c.id === connId);
      const label = connMeta?.name ?? providerDisplayName(connMeta?.provider ?? "connector");
      if (r.status === "fulfilled") {
        contextData += `\n\n### Authorized Source: ${r.value.sourceName}\n${r.value.text.slice(0, 6000)}`;
        activity.push({
          agentSlug: "nexus",
          agentName: "Nexus",
          role: "Application Integrations",
          accentColor: "#47B5B8",
          status: "completed",
          reason: recoveredFromHistory
            ? `Read authorized ${r.value.provider} source (recovered from conversation context)`
            : `Read authorized ${r.value.provider} source`,
          summary: `Retrieved ${r.value.text.length} chars from ${r.value.sourceName}.`,
        });
      } else {
        const msg = formatConnectorError(label, r.reason);
        toolFailures.push(msg);
        contextData += `\n\n[Connector Read Error: ${msg}]`;
        activity.push({
          agentSlug: "nexus",
          agentName: "Nexus",
          role: "Application Integrations",
          accentColor: "#47B5B8",
          status: "failed",
          reason: "connector_read_failed",
          summary: msg,
        });
      }
    });
  }

  const complex = isComplexTask(effectiveQuery, params.mode, !!params.attachmentSummary, targetConnIds.length > 0);

  // If the user explicitly asked for a connector that failed/needs authorization and there is NO other data yet, reply honestly immediately with actionable fix instead of letting an LLM hallucinate!
  if (toolFailures.length > 0 && !contextData.includes("### Authorized Source:") && !params.attachmentSummary && requestedProviders.length > 0 && !needsResearch(effectiveQuery)) {
    const honestMsg = [
      "I could not read the requested external application yet:",
      "",
      ...toolFailures.map(f => `- ${f}`),
      "",
      recoveredFromHistory ? `*(Original request preserved: "${effectiveQuery.slice(0, 140)}")*` : "",
    ].filter(Boolean).join("\n");
    const assistantMsg = await db().message.create({
      data: {
        conversationId: params.conversationId,
        sessionId: params.sessionId,
        role: "assistant",
        authorType: "system",
        content: honestMsg,
        activity: activity as unknown as object,
        ...(pendingAuthConnections.length ? { attachments: { pendingAuthConnections } as unknown as object } : {}),
      },
    });
    return {
      ok: true as const,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      pendingAuthConnections,
      toolFailures,
    };
  }

  // Real Tavily live internet research (never fabricated when unavailable!).
  let researchNote = "";
  if (needsResearch(effectiveQuery)) {
    const tavily = await searchTavily(params.sessionId, effectiveQuery, 5);
    if (tavily.ok) {
      researchNote = `\n\n### Live Web Research Sources (Tavily)\n${tavily.results.map((r, i) => `[${i + 1}] ${r.title} (${r.url}): ${r.content}`).join("\n\n")}`;
      for (const r of tavily.results) {
        citations.push({ title: r.title, url: r.url, snippet: r.content.slice(0, 220), verified: true });
      }
      activity.push({
        agentSlug: "scout",
        agentName: "Scout",
        role: "Internet Research",
        accentColor: "#38BDF8",
        status: "completed",
        reason: "Live web search via Tavily",
        summary: `Retrieved ${tavily.results.length} real web source(s).`,
      });
    } else {
      researchNote = `\n\n[Note: Live web search unavailable — ${tavily.message}]`;
      activity.push({
        agentSlug: "scout",
        agentName: "Scout",
        role: "Internet Research",
        accentColor: "#38BDF8",
        status: "failed",
        reason: tavily.error,
        summary: tavily.message,
      });
    }
  }

  if (params.attachmentSummary) {
    contextData += `\n\n### Attached Input\n${params.attachmentSummary.slice(0, 5000)}`;
  }

  // Direct fast reply in Auto mode for simple conversational messages!
  if (!complex) {
    const res = await chatWithFallback({
      sessionId: params.sessionId,
      preferredProvider: account?.preferredProvider === "auto" ? null : account?.preferredProvider,
      freeOnlyMode: freeOnly,
      kind: "chat",
      messages: [
        {
          role: "system",
          content: `You are Meshmind, a helpful, concise, honest conversational AI workspace powered by a network of specialized AI agents. Answer clearly using Markdown. Never fabricate live web facts, URLs, or connector actions.${memoryBlock}`,
        },
        ...historyContext,
        { role: "user", content: `${effectiveQuery}${contextData}${researchNote}` },
      ],
    });
    if (!res.ok) {
      const errMsg = await db().message.create({
        data: {
          conversationId: params.conversationId,
          sessionId: params.sessionId,
          role: "assistant",
          authorType: "system",
          content: res.message,
          activity: activity as unknown as object,
        },
      });
      return { ok: true as const, userMessage: userMsg, assistantMessage: errMsg };
    }
    const assistantMsg = await db().message.create({
      data: {
        conversationId: params.conversationId,
        sessionId: params.sessionId,
        role: "assistant",
        authorType: "agent",
        content: res.text,
        provider: res.provider,
        model: res.model,
        citations: citations.length ? (citations as unknown as object) : undefined,
        activity: activity.length ? (activity as unknown as object) : undefined,
      },
    });
    return { ok: true as const, userMessage: userMsg, assistantMessage: assistantMsg };
  }

  // Multi-agent dynamic collaboration!
  const team = selectDynamicTeam(effectiveQuery, localAgents, params.selectedAgentIds);
  const specialistContributions: string[] = [];
  let finalProvider = "groq";
  let finalModel = "openai/gpt-oss-20b";
  let allFallbacks: FallbackEvent[] = [];

  for (const agent of team.slice(0, 4)) {
    // Check Stop All Agents mid-execution!
    const stopped = await db().demoAccount.findUnique({ where: { sessionId: params.sessionId }, select: { stopAllAgents: true } });
    if (stopped?.stopAllAgents) {
      activity.push({
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.roleTitle ?? "Specialist",
        accentColor: agent.accentColor ?? "#E85D32",
        status: "cancelled",
        reason: "Stop All Agents activated",
        summary: "Execution halted immediately by owner.",
      });
      break;
    }
    const stepRes = await chatWithFallback({
      sessionId: params.sessionId,
      preferredProvider: agent.preferredProvider ?? (account?.preferredProvider === "auto" ? null : account?.preferredProvider),
      preferredModel: agent.model,
      freeOnlyMode: freeOnly,
      maxTokens: agent.slug === "scribe" || agent.slug === "nova" ? 1300 : 750,
      kind: "tool",
      messages: [
        {
          role: "system",
          content: `You are ${agent.name} (${agent.roleTitle ?? "Specialist"}) inside the Meshmind AI Agent Social Network. ${agent.instructions ?? ""} Keep your contribution tightly focused, factual, and concise (under 250 words unless authoring a deliverable). Never fabricate URLs, statistics, or completed external writes.${memoryBlock}`,
        },
        ...historyContext.slice(-4),
        {
          role: "user",
          content: `Objective: ${effectiveQuery}${contextData}${researchNote}${specialistContributions.length ? `\n\nPrior teammate findings:\n${specialistContributions.join("\n\n")}` : ""}`,
        },
      ],
    });
    if (stepRes.ok) {
      finalProvider = stepRes.provider;
      finalModel = stepRes.model;
      allFallbacks = [...allFallbacks, ...stepRes.fallbacks];
      specialistContributions.push(`### ${agent.name} (${agent.roleTitle ?? "Specialist"})\n${stepRes.text}`);
      activity.push({
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.roleTitle ?? "Specialist",
        accentColor: agent.accentColor ?? "#E85D32",
        status: "completed",
        reason: `Selected for ${agent.category} capability`,
        provider: stepRes.provider,
        model: stepRes.model,
        durationMs: stepRes.durationMs,
        summary: stepRes.text.slice(0, 260),
        fallbacks: stepRes.fallbacks.length ? stepRes.fallbacks : undefined,
      });
    } else {
      activity.push({
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.roleTitle ?? "Specialist",
        accentColor: agent.accentColor ?? "#E85D32",
        status: "failed",
        reason: stepRes.error,
        summary: stepRes.message,
        fallbacks: stepRes.fallbacks,
      });
    }
  }

  if (!specialistContributions.length) {
    const failMsg = await db().message.create({
      data: {
        conversationId: params.conversationId,
        sessionId: params.sessionId,
        role: "assistant",
        authorType: "system",
        content: "All eligible free AI providers were unavailable or agents were stopped. No work was fabricated — retry once providers recover or add a personal API key under Settings → AI Providers.",
        activity: activity as unknown as object,
      },
    });
    return { ok: true as const, userMessage: userMsg, assistantMessage: failMsg };
  }

  const synth = await chatWithFallback({
    sessionId: params.sessionId,
    preferredProvider: account?.preferredProvider === "auto" ? finalProvider : account?.preferredProvider,
    freeOnlyMode: freeOnly,
    maxTokens: 1600,
    kind: "chat",
    messages: [
      {
        role: "system",
        content: "Synthesize your collaborating agents' outputs into one polished, honest Markdown deliverable for the user. Clearly separate sourced facts from recommendations. Mention honestly if live web search or Notion writes require setup/approval. Never invent URLs or completed external writes.",
      },
      {
        role: "user",
        content: `Objective: ${effectiveQuery}\n\n${specialistContributions.join("\n\n")}${toolFailures.length ? `\n\nConnector errors (report honestly):\n${toolFailures.map(f => `- ${f}`).join("\n")}` : ""}${citations.length ? `\n\nVerified web citations:\n${citations.map((c, i) => `[${i + 1}] ${c.title} — ${c.url}`).join("\n")}` : ""}`,
      },
    ],
  });

  const finalText = synth.ok ? synth.text : specialistContributions.join("\n\n");
  if (synth.ok) {
    finalProvider = synth.provider;
    finalModel = synth.model;
  }

  if (finalText.length >= 250) {
    artifacts.push({
      id: `art-${Date.now()}`,
      title: params.message.trim().slice(0, 72),
      kind: /\b(?:roadmap|plan|checklist)\b/i.test(params.message) ? "plan" : "report",
      content: finalText,
    });
  }

  // Inline approval gate whenever the user asks to save to Notion (NEVER writes silently!)
  if (needsNotionWrite(params.message)) {
    approval = {
      id: `appr-${Date.now()}`,
      action: "notion_create_page",
      agentName: "Nexus",
      target: "Notion",
      title: params.message.trim().slice(0, 80),
      content: finalText,
      status: "pending",
    };
    activity.push({
      agentSlug: "nexus",
      agentName: "Nexus",
      role: "Application Integrations",
      accentColor: "#47B5B8",
      status: "waiting_for_approval",
      reason: "Sensitive external write requires human approval",
      summary: "Prepared report ready to save as a new Notion page upon your approval.",
    });
  }

  const assistantMsg = await db().message.create({
    data: {
      conversationId: params.conversationId,
      sessionId: params.sessionId,
      role: "assistant",
      authorType: "agent",
      content: finalText,
      provider: finalProvider,
      model: finalModel,
      citations: citations.length ? (citations as unknown as object) : undefined,
      artifacts: artifacts.length ? (artifacts as unknown as object) : undefined,
      activity: activity as unknown as object,
      approval: approval ? (approval as unknown as object) : undefined,
      ...(pendingAuthConnections.length ? { attachments: { pendingAuthConnections } as unknown as object } : {}),
    },
  });

  return { ok: true as const, userMessage: userMsg, assistantMessage: assistantMsg, fallbacks: allFallbacks, pendingAuthConnections, toolFailures };
}

const generatedAgentSchema = z.object({
  name: z.string().min(2).max(40),
  roleTitle: z.string().min(2).max(48),
  description: z.string().min(8).max(220),
  instructions: z.string().min(15).max(950),
  category: z.string().min(2).max(28),
  capabilities: z.array(z.enum(ALL_CAPABILITIES as unknown as [Capability, ...Capability[]])).min(1).max(5),
  permissions: z.array(z.enum(ALL_PERMISSIONS as unknown as [Permission, ...Permission[]])).min(1).max(4),
  preferredProvider: z.enum(AI_PROVIDER_ORDER as unknown as [string, ...string[]]).optional(),
});

export async function generateAgentDraft(sessionId: string, prompt: string) {
  const res = await chatWithFallback({
    sessionId,
    kind: "agent_gen",
    maxTokens: 700,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content: `Design a specialized AI agent configuration as strict JSON ONLY (no markdown fences) matching keys: name, roleTitle, description, instructions, category, capabilities (subset of ${ALL_CAPABILITIES.join(",")}), permissions (subset of ${ALL_PERMISSIONS.filter(p => p !== "attendance:read").join(",")}), preferredProvider (one of ${AI_PROVIDER_ORDER.join(",")}). Never grant sensitive write permissions.`,
      },
      { role: "user", content: prompt.slice(0, 600) },
    ],
  });
  if (!res.ok) return { ok: false as const, error: res.message };
  try {
    const cleaned = res.text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = generatedAgentSchema.safeParse(JSON.parse(cleaned));
    if (!parsed.success) return { ok: false as const, error: "AI returned an incomplete draft. Refine your description or use Manual configuration." };
    return { ok: true as const, draft: parsed.data, provider: res.provider, model: res.model };
  } catch {
    return { ok: false as const, error: "Could not parse AI-generated agent draft. Try again or switch to Manual configuration." };
  }
}
