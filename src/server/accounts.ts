import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { accountInput, accountSettings, syntheticEmail } from "@/domain/account";
import { constantTimeCode, newToken } from "@/domain/session-security";
import { ApiError, requireBackendConfig } from "./config";
import { db } from "./db";
import { createGuest, createProductWorkspace, PRODUCT_SESSION_DAYS } from "./sessions";
import { authRejection, storageDiagnostic } from "@/domain/diagnostics";
import { productAdminSecret, productAuthSettings, productAccountInput } from "@/domain/product";

type Settings = NonNullable<ReturnType<typeof accountSettings>>;
export const accountsAvailable = () => !!accountSettings(process.env);
export const productAccountsAvailable = () => !!productAuthSettings(process.env);
export const authAdminDeleteAvailable = () => !!productAdminSecret(process.env);

async function provider(
  config: Pick<Settings, "url" | "publishable">,
  path: string,
  key: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: object,
  bearer?: string,
) {
  try {
    const res = await fetch(config.url + "/auth/v1/" + path, {
      method,
      headers: {
        apikey: key,
        "Content-Type": "application/json",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if ((method === "DELETE" || res.status === 204) && res.ok) {
      await res.body?.cancel();
      return null;
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Error("empty response");
    let size = 0;
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 65536) {
          await reader.cancel();
          throw new Error("large response");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    let data: unknown;
    const rawText = Buffer.concat(chunks).toString("utf8");
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      if (res.ok) throw new Error("invalid provider response");
    }
    if (!res.ok) {
      const rejection = authRejection(res.status, data);
      console.warn("Meshmind Auth provider:", rejection.code, "HTTP", res.status);
      throw new ApiError(rejection.status, rejection.code);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(503, "account_provider_unavailable");
  }
}

async function reserve(scope: string, max: number) {
  const now = new Date(Math.floor(Date.now() / 3600000) * 3600000);
  let rows: { counter: number }[];
  try {
    rows = await db().$queryRaw<{ counter: number }[]>`INSERT INTO "meshmind"."QuotaWindow" ("scope","windowAt","counter") VALUES (${scope},${now},1) ON CONFLICT ("scope","windowAt") DO UPDATE SET "counter"="QuotaWindow"."counter"+1 WHERE "QuotaWindow"."counter"<${max} RETURNING "counter"`;
  } catch (error) {
    const diagnostic = storageDiagnostic(error);
    console.error("Meshmind Auth: account quota storage", diagnostic.codes.join(",") || "unclassified", diagnostic.timeout ? "timeout" : "");
    throw new ApiError(503, "account_storage_unavailable");
  }
  if (!rows.length) throw new ApiError(429, "account_quota_reached");
}

const userId = z.object({ id: z.uuid() });

export async function accountSession(input: z.infer<typeof accountInput>) {
  const backend = requireBackendConfig();
  const config = accountSettings(process.env);
  if (!config) throw new ApiError(503, "account_not_enabled");
  const email = syntheticEmail(input.handle);
  if (input.action === "signup") {
    if (!constantTimeCode(input.accessCode, backend.accessCode)) throw new ApiError(403, "invalid_access_code");
    await reserve("account-signup", 5);
    const user = userId.safeParse(await provider(config, "admin/users", config.secret, "POST", { email, password: input.password, email_confirm: true }));
    if (!user.success) throw new ApiError(503, "account_provider_unavailable");
    try {
      return await createGuest(input.accessCode, { authUserId: user.data.id, handle: input.handle });
    } catch (err) {
      try { await provider(config, "admin/users/" + user.data.id, config.secret, "DELETE"); }
      catch { console.warn("Meshmind: synthetic account rollback requires administrator review"); }
      throw err;
    }
  }
  await reserve("account-login", 30);
  await reserve("login-" + createHash("sha256").update(input.handle).digest("hex").slice(0, 48), 5);
  const parsed = z.object({ user: userId }).safeParse(await provider(config, "token?grant_type=password", config.publishable, "POST", { email, password: input.password }));
  if (!parsed.success) throw new ApiError(403, "account_credentials_rejected");
  const account = await db().demoAccount.findUnique({ where: { authUserId: parsed.data.user.id }, select: { handle: true, sessionId: true, kind: true } });
  if (!account || account.kind !== "demo" || account.handle !== input.handle) throw new ApiError(403, "account_credentials_rejected");
  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + 8 * 3600000);
  await db().demoSession.update({ where: { id: account.sessionId }, data: { tokenHash: hash, expiresAt } });
  return { token, expiresAt };
}

export async function productAccountSession(input: z.infer<typeof productAccountInput>) {
  const backend = requireBackendConfig();
  const config = productAuthSettings(process.env);
  if (!config) throw new ApiError(503, "product_account_not_configured");
  const digest = createHash("sha256").update(input.email).digest("hex").slice(0, 44);

  if (input.action === "recover") {
    await reserve("product-recover", 20);
    await reserve("recover-" + digest, 4);
    await provider(
      config,
      "recover?redirect_to=" + encodeURIComponent(backend.origin + "/auth/confirmed?flow=recovery"),
      config.publishable,
      "POST",
      { email: input.email },
    );
    return { pending: true as const, recovery: true as const };
  }

  if (input.action === "resend") {
    await reserve("product-resend", 20);
    await reserve("resend-" + digest, 4);
    await provider(config, "resend", config.publishable, "POST", { type: "signup", email: input.email });
    return { pending: true as const };
  }

  if (input.action === "signup") {
    await reserve("product-signup", 15);
    await reserve("signup-" + digest, 4);
    await provider(
      config,
      "signup?redirect_to=" + encodeURIComponent(backend.origin + "/auth/confirmed"),
      config.publishable,
      "POST",
      { email: input.email, password: input.password, data: { full_name: input.fullName } },
    );
    return { pending: true as const };
  }

  await reserve("product-login", 60);
  await reserve("product-login-" + digest, 8);
  const parsed = z.object({
    user: z.object({
      id: z.uuid(),
      email: z.email(),
      email_confirmed_at: z.string().min(1),
      user_metadata: z.record(z.string(), z.unknown()).optional(),
    }),
  }).safeParse(await provider(config, "token?grant_type=password", config.publishable, "POST", { email: input.email, password: input.password }));

  if (!parsed.success || parsed.data.user.email.toLowerCase() !== input.email || !Number.isFinite(Date.parse(parsed.data.user.email_confirmed_at))) {
    throw new ApiError(400, "account_credentials_rejected");
  }

  const authUserId = parsed.data.user.id;
  const verifiedAt = new Date(parsed.data.user.email_confirmed_at);
  const metaName = typeof parsed.data.user.user_metadata?.full_name === "string"
    ? parsed.data.user.user_metadata.full_name.trim().slice(0, 100)
    : null;

  let account = await db().demoAccount.findUnique({
    where: { authUserId },
    select: { kind: true, sessionId: true, fullName: true, email: true },
  });

  if (!account) {
    try {
      return { pending: false as const, ...await createProductWorkspace(authUserId, { fullName: metaName || null, email: input.email, emailVerifiedAt: verifiedAt }) };
    } catch (error) {
      account = await db().demoAccount.findUnique({
        where: { authUserId },
        select: { kind: true, sessionId: true, fullName: true, email: true },
      });
      if (!account) throw error;
    }
  }
  if (account.kind !== "product") throw new ApiError(403, "account_credentials_rejected");

  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + PRODUCT_SESSION_DAYS * 24 * 3600000);
  await db().$transaction(async tx => {
    await tx.demoSession.update({ where: { id: account!.sessionId }, data: { tokenHash: hash, expiresAt } });
    await tx.demoAccount.update({
      where: { authUserId },
      data: {
        email: input.email,
        emailVerifiedAt: verifiedAt,
        ...(!account!.fullName && metaName ? { fullName: metaName, profileCompletedAt: new Date() } : {}),
      },
    });
  });
  return { pending: false as const, token, expiresAt };
}

export async function getProfileDto(sessionId: string) {
  let account = await db().demoAccount.findUnique({
    where: { sessionId },
    select: {
      authUserId: true,
      handle: true,
      kind: true,
      fullName: true,
      email: true,
      emailVerifiedAt: true,
      avatarData: true,
      profileCompletedAt: true,
      createdAt: true,
    },
  });
  if (!account) return null;

  // When server-side Supabase Auth secret key is configured, always sync the live verified email.
  const config = productAuthSettings(process.env);
  const adminSecret = productAdminSecret(process.env);
  if (account.kind === "product" && config && adminSecret) {
    try {
      const liveUser = z.object({
        email: z.email().optional(),
        email_confirmed_at: z.string().nullable().optional(),
        user_metadata: z.record(z.string(), z.unknown()).optional(),
      }).safeParse(await provider(config, `admin/users/${account.authUserId}`, adminSecret, "GET"));
      if (liveUser.success && liveUser.data.email) {
        const nextEmail = liveUser.data.email.toLowerCase();
        const nextVerified = liveUser.data.email_confirmed_at && Number.isFinite(Date.parse(liveUser.data.email_confirmed_at))
          ? new Date(liveUser.data.email_confirmed_at)
          : account.emailVerifiedAt;
        const metaName = typeof liveUser.data.user_metadata?.full_name === "string"
          ? liveUser.data.user_metadata.full_name.trim().slice(0, 100)
          : null;
        if (nextEmail !== account.email || (!account.emailVerifiedAt && nextVerified) || (!account.fullName && metaName)) {
          account = await db().demoAccount.update({
            where: { sessionId },
            data: {
              email: nextEmail,
              ...(nextVerified ? { emailVerifiedAt: nextVerified } : {}),
              ...(!account.fullName && metaName ? { fullName: metaName, profileCompletedAt: new Date() } : {}),
            },
            select: {
              authUserId: true,
              handle: true,
              kind: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
              avatarData: true,
              profileCompletedAt: true,
              createdAt: true,
            },
          });
        }
      }
    } catch {
      /* fall back gracefully to cached verified email without failing profile view */
    }
  }

  return {
    handle: account.handle,
    kind: account.kind as "demo" | "product",
    fullName: account.fullName,
    email: account.email,
    emailVerifiedAt: account.emailVerifiedAt?.toISOString() ?? null,
    avatarData: account.avatarData,
    profileCompletedAt: account.profileCompletedAt?.toISOString() ?? null,
    createdAt: account.createdAt.toISOString(),
    needsProfileCompletion: account.kind === "product" && !account.fullName,
    authDeleteAvailable: authAdminDeleteAvailable(),
  };
}

export async function updateProfileName(sessionId: string, fullName: string) {
  const account = await db().demoAccount.findUnique({ where: { sessionId }, select: { kind: true } });
  if (!account || account.kind !== "product") throw new ApiError(403, "customer_account_required");
  await db().demoAccount.update({
    where: { sessionId },
    data: { fullName: fullName.trim().slice(0, 100), profileCompletedAt: new Date() },
  });
  return getProfileDto(sessionId);
}

export async function updateProfileAvatar(sessionId: string, avatarData: string | null) {
  const account = await db().demoAccount.findUnique({ where: { sessionId }, select: { kind: true } });
  if (!account || account.kind !== "product") throw new ApiError(403, "customer_account_required");
  await db().demoAccount.update({
    where: { sessionId },
    data: { avatarData },
  });
  return getProfileDto(sessionId);
}

export async function changeProductEmail(sessionId: string, currentPassword: string, newEmail: string) {
  const config = productAuthSettings(process.env);
  if (!config) throw new ApiError(503, "product_account_not_configured");
  const account = await db().demoAccount.findUnique({ where: { sessionId }, select: { kind: true, email: true } });
  if (!account || account.kind !== "product" || !account.email) throw new ApiError(403, "customer_account_required");
  const auth = z.object({ access_token: z.string().min(10) }).safeParse(
    await provider(config, "token?grant_type=password", config.publishable, "POST", { email: account.email, password: currentPassword }),
  );
  if (!auth.success) throw new ApiError(403, "account_credentials_rejected");
  await provider(config, "user", config.publishable, "PUT", { email: newEmail.toLowerCase() }, auth.data.access_token);
  return { pendingVerification: true as const, requestedEmail: newEmail.toLowerCase() };
}

export async function changeProductPassword(sessionId: string, currentPassword: string, newPassword: string) {
  const config = productAuthSettings(process.env);
  if (!config) throw new ApiError(503, "product_account_not_configured");
  const account = await db().demoAccount.findUnique({ where: { sessionId }, select: { kind: true, email: true } });
  if (!account || account.kind !== "product" || !account.email) throw new ApiError(403, "customer_account_required");
  const auth = z.object({ access_token: z.string().min(10) }).safeParse(
    await provider(config, "token?grant_type=password", config.publishable, "POST", { email: account.email, password: currentPassword }),
  );
  if (!auth.success) throw new ApiError(403, "account_credentials_rejected");
  await provider(config, "user", config.publishable, "PUT", { password: newPassword }, auth.data.access_token);
  return { updated: true as const };
}

export async function resetPasswordWithRecoveryToken(accessToken: string, newPassword: string) {
  const config = productAuthSettings(process.env);
  if (!config) throw new ApiError(503, "product_account_not_configured");
  await provider(config, "user", config.publishable, "PUT", { password: newPassword }, accessToken);
  return { updated: true as const };
}

export async function deleteFullProductAccount(sessionId: string, workspaceOnly = false) {
  const account = await db().demoAccount.findUnique({ where: { sessionId }, select: { authUserId: true, kind: true } });
  if (!account || account.kind !== "product") throw new ApiError(403, "customer_account_required");
  const config = productAuthSettings(process.env);
  const adminSecret = productAdminSecret(process.env);

  if (adminSecret && config && !workspaceOnly) {
    await provider(config, `admin/users/${account.authUserId}`, adminSecret, "DELETE");
    await db().demoSession.delete({ where: { id: sessionId } });
    return { deletedAuthAccount: true as const, deletedWorkspace: true as const };
  }
  if (!workspaceOnly) {
    throw new ApiError(503, "auth_admin_key_required");
  }
  await db().demoSession.delete({ where: { id: sessionId } });
  return { deletedAuthAccount: false as const, deletedWorkspace: true as const };
}
