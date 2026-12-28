"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Brand } from "@/components/brand";

export default function Confirmed() {
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    const params = new URLSearchParams(hash);
    const type = params.get("type");
    const token = params.get("access_token");
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (type === "recovery" && token && token.length >= 20) {
      const frame = requestAnimationFrame(() => setRecoveryToken(token));
      return () => cancelAnimationFrame(frame);
    }
  }, []);

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    if (!recoveryToken) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/profile/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "recover_complete", accessToken: recoveryToken, newPassword: password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Password update failed").replaceAll("_", " "));
      setRecoveryToken(null);
      setPassword("");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="workspace-page">
      <section className="guest-panel account-panel">
        <Brand />
        {recoveryToken && !done ? (
          <>
            <h1>Set a new password.</h1>
            <p className="intro">Choose a strong password of at least 12 characters. The recovery token is cleared from your browser URL immediately.</p>
            <form onSubmit={handleReset}>
              <label htmlFor="new-recovery-pw">New password</label>
              <input id="new-recovery-pw" type="password" required minLength={12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" />
              <button className="primary-button" type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
            </form>
            {error && <p className="workspace-error" role="alert">{error}</p>}
          </>
        ) : done ? (
          <>
            <h1>Password updated.</h1>
            <p className="intro">Your password has been updated. Sign in with your email and new password to access your workspace.</p>
            <Link className="primary-button" href="/workspace?entry=login">Sign in</Link>
          </>
        ) : (
          <>
            <h1>Continue to sign in.</h1>
            <p className="intro">If your verification link was accepted, sign in with your email and password to open your private workspace. If it expired, request a new verification email from the sign-in screen.</p>
            <Link className="primary-button" href="/workspace?entry=login">Sign in</Link>
          </>
        )}
      </section>
    </main>
  );
}
