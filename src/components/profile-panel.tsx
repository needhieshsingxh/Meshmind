"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Camera, CheckCircle2, Eye, EyeOff, KeyRound, LogOut, Mail, ShieldAlert, SlidersHorizontal, Trash2, User } from "lucide-react";
import { PreferenceControls, usePreferences } from "./preferences";

export type UserProfileDto = {
  fullName: string | null;
  email: string | null;
  emailVerifiedAt?: string | null;
  avatarData: string | null;
  handle: string;
  kind: "demo" | "product";
  createdAt: string;
  needsProfileCompletion: boolean;
  authDeleteAvailable: boolean;
};

function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  minLength = 12,
  maxLength = 128,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="pw-wrap">
      <input
        id={id}
        type={visible ? "text" : "password"}
        required
        minLength={minLength}
        maxLength={maxLength}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
      />
      <button type="button" className="pw-toggle" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(v => !v)}>
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

async function compressAvatar(file: File): Promise<File> {
  if (file.size <= 165_000) return file;
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") return file;
  const bitmap = await createImageBitmap(file);
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.82))
    ?? await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) return file;
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `avatar.${ext}`, { type: blob.type });
}

export function ProfileAvatarBadge({ profile, size = 34 }: { profile: UserProfileDto | null; size?: number }) {
  const initial = (profile?.fullName?.trim() || profile?.email?.trim() || "M").slice(0, 1).toUpperCase();
  if (profile?.avatarData) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={profile.avatarData}
        alt={profile.fullName ?? profile.email ?? "User avatar"}
        width={size}
        height={size}
        className="user-avatar-img"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span className="user-avatar-initial" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.44) }}>
      {initial}
    </span>
  );
}

export function ProfileCompletionBanner({
  onCompleted,
}: {
  onCompleted: (profile: UserProfileDto) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Could not save profile").replaceAll("_", " "));
      onCompleted(data.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save name.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-card profile-complete-banner" role="region" aria-label="Complete your profile">
      <div>
        <strong>Add your name to finish setup</strong>
        <p className="muted">Your account was created before full names were required. Save it once without affecting existing missions or agents.</p>
      </div>
      <form className="inline-form" onSubmit={save}>
        <input required minLength={2} maxLength={100} value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your full name" aria-label="Full name" />
        <button type="submit" className="primary-button" disabled={busy || fullName.trim().length < 2}>
          {busy ? "Saving…" : "Save name"}
        </button>
      </form>
      {error && <p className="workspace-error" role="alert">{error}</p>}
    </div>
  );
}

export function ProfilePanel({
  profile,
  onProfileChange,
  onLogout,
  onAccountDeleted,
}: {
  profile: UserProfileDto | null;
  onProfileChange: (next: UserProfileDto) => void;
  onLogout: () => void;
  onAccountDeleted: (message: string) => void;
}) {
  const { theme, setTheme, t } = usePreferences();
  const [fullName, setFullName] = useState(profile?.fullName ?? "");
  const [emailPw, setEmailPw] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const [workspaceOnly, setWorkspaceOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  if (!profile) {
    return (
      <section className="customer-panel">
        <h2>{t("Profile & Account", "प्रोफ़ाइल और खाता")}</h2>
        <p className="muted">Demo guest sessions do not store personal user profiles. Create a workspace account to manage your profile.</p>
      </section>
    );
  }

  const displayName = profile.fullName?.trim() || (profile.email ? profile.email.split("@")[0] : "Add your name");
  const displayEmail = profile.email?.trim() || null;

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Update failed").replaceAll("_", " "));
      onProfileChange(data.profile);
      setNotice("Full name updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update name.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(e: ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const file = await compressAvatar(rawFile);
      if (file.size > 180_000) throw new Error("Compressed image is still above 180 KB. Choose a smaller PNG, JPEG, or WebP image.");
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/profile/avatar", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? String(data.error ?? "Upload failed").replaceAll("_", " "));
      onProfileChange(data.profile);
      setNotice(rawFile.size > file.size ? "Profile picture compressed and updated." : "Profile picture updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload picture.");
    } finally {
      setBusy(false);
    }
  }

  async function removeAvatar() {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error("Could not remove picture.");
      onProfileChange(data.profile);
      setNotice("Profile picture removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submitEmailChange(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/profile/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "email", currentPassword: emailPw, newEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Email update failed").replaceAll("_", " "));
      setEmailPw(""); setNewEmail("");
      setNotice(`Verification link requested for ${data.requestedEmail ?? "your new email"}. Confirm it before your verified address updates.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change email.");
    } finally {
      setBusy(false);
    }
  }

  async function submitPasswordChange(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/profile/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "password", currentPassword: curPw, newPassword: newPw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Password update failed").replaceAll("_", " "));
      setCurPw(""); setNewPw("");
      setNotice("Password updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change password.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    if (confirmDelete !== "DELETE") return;
    if (!window.confirm(profile?.authDeleteAvailable
      ? "Permanently delete your authentication account AND all workspace missions, agents, keys, and connections?"
      : "Delete all workspace missions, agents, keys, and connections? (Your Supabase Auth login requires SUPABASE_AUTH_SECRET_KEY to delete automatically.)")) {
      return;
    }
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE", ...(workspaceOnly ? { workspaceOnly: true } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error === "auth_admin_key_required"
          ? "Set SUPABASE_AUTH_SECRET_KEY in .env to delete the Supabase Auth account itself, or check 'Delete workspace data only' below."
          : String(data.error ?? "Deletion failed").replaceAll("_", " "));
      }
      onAccountDeleted(data.deletedAuthAccount
        ? "Your account and all workspace data have been permanently deleted."
        : "Your workspace data was deleted. Remove your email login in Supabase Auth if you no longer need it.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deletion failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>{t("Profile & Account", "प्रोफ़ाइल और खाता")}</h2>
          <p className="muted">Compact identity, security, preferences, and lifecycle controls for your private workspace.</p>
        </div>
        <button type="button" className="secondary-button" onClick={onLogout}>
          <LogOut size={15} /> {t("Sign out", "साइन आउट")}
        </button>
      </div>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      <div className="profile-grid">
        {/* 1. Profile */}
        <article className="panel-card profile-section-card">
          <h3><User size={16} /> Profile</h3>
          <div className="profile-header-row">
            <ProfileAvatarBadge profile={profile} size={60} />
            <div style={{ minWidth: 0 }}>
              <strong style={{ display: "block", fontSize: 17 }}>{displayName}</strong>
              {displayEmail ? (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
                  <span className="muted" style={{ fontSize: 13 }}>{displayEmail}</span>
                  {profile.emailVerifiedAt && (
                    <span className="verified-pill"><CheckCircle2 size={11} /> Verified</span>
                  )}
                </div>
              ) : (
                <span className="muted" style={{ fontSize: 12 }}>Sign out and sign in once to sync your verified email address.</span>
              )}
              <small className="muted" style={{ display: "block", marginTop: 2 }}>
                Member since {new Date(profile.createdAt).toLocaleDateString()}
              </small>
            </div>
          </div>

          <div className="button-row">
            <label className="compact-button file-import">
              <Camera size={14} /> {profile.avatarData ? "Replace photo" : "Upload photo"}
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => void uploadAvatar(e)} />
            </label>
            {profile.avatarData && (
              <button type="button" className="compact-button danger" disabled={busy} onClick={() => void removeAvatar()}>
                <Trash2 size={13} /> Remove
              </button>
            )}
          </div>
          <small className="muted">Auto-compressed client-side to ≤180 KB (PNG/JPEG/WebP, magic-byte verified).</small>

          <form className="connector-form" style={{ margin: 0 }} onSubmit={saveName}>
            <label htmlFor="prof-name">Full name</label>
            <input id="prof-name" required minLength={2} maxLength={100} value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your full name" />
            <button type="submit" className="primary-button" disabled={busy || fullName.trim().length < 2}>Save name</button>
          </form>
        </article>

        {/* 2. Preferences */}
        <article className="panel-card profile-section-card">
          <h3><SlidersHorizontal size={16} /> Preferences</h3>
          <p className="muted" style={{ fontSize: 12 }}>Saved locally across reloads. UI language is independent of voice input/output language.</p>
          <div className="profile-pref-row">
            <div>
              <strong style={{ fontSize: 13 }}>{t("Appearance", "रूप और रंग")}</strong>
              <p className="muted" style={{ fontSize: 12 }}>Dark, light, or system theme</p>
            </div>
            <div className="entry-tabs" style={{ margin: 0 }}>
              {(["dark", "light", "system"] as const).map(opt => (
                <button key={opt} type="button" style={{ padding: "6px 10px", fontSize: 12 }} className={theme === opt ? "active-entry" : ""} onClick={() => setTheme(opt)}>
                  {opt[0].toUpperCase() + opt.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="profile-pref-row">
            <div>
              <strong style={{ fontSize: 13 }}>{t("Language", "भाषा")}</strong>
              <p className="muted" style={{ fontSize: 12 }}>English or Hindi interface</p>
            </div>
            <PreferenceControls />
          </div>
        </article>

        {/* 3. Account Security — Email Change */}
        <article className="panel-card profile-section-card">
          <h3><Mail size={16} /> Email address</h3>
          <p className="muted" style={{ fontSize: 12 }}>
            Current verified email: <strong>{displayEmail ?? "Sync required on next sign-in"}</strong>. Changing sends a verification link via Supabase Auth.
          </p>
          <form className="connector-form" style={{ margin: 0 }} onSubmit={submitEmailChange}>
            <label htmlFor="prof-new-email">New email address</label>
            <input id="prof-new-email" type="email" required value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="new-email@example.com" />
            <label htmlFor="prof-email-pw">Current password</label>
            <PasswordInput id="prof-email-pw" value={emailPw} onChange={setEmailPw} placeholder="Enter current password" autoComplete="current-password" />
            <button type="submit" className="secondary-button" disabled={busy}>Request email change</button>
          </form>
        </article>

        {/* 4. Account Security — Change Password */}
        <article className="panel-card profile-section-card">
          <h3><KeyRound size={16} /> Change password</h3>
          <p className="muted" style={{ fontSize: 12 }}>Verify your current password to set a new password of at least 12 characters.</p>
          <form className="connector-form" style={{ margin: 0 }} onSubmit={submitPasswordChange}>
            <label htmlFor="prof-cur-pw">Current password</label>
            <PasswordInput id="prof-cur-pw" value={curPw} onChange={setCurPw} placeholder="Enter current password" autoComplete="current-password" />
            <label htmlFor="prof-new-pw">New password</label>
            <PasswordInput id="prof-new-pw" value={newPw} onChange={setNewPw} placeholder="At least 12 characters" autoComplete="new-password" />
            <button type="submit" className="secondary-button" disabled={busy}>Update password</button>
          </form>
        </article>
      </div>

      {/* 5. Danger Zone */}
      <div className="panel-card danger-zone">
        <h3><ShieldAlert size={16} /> Danger Zone — Delete account</h3>
        <p className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
          {profile.authDeleteAvailable
            ? "Deletes your Supabase Auth login AND all workspace missions, agents, connections, API keys, and encrypted secrets permanently."
            : "SUPABASE_AUTH_SECRET_KEY is not configured on this server, so automatic deletion of the Supabase Auth login row is unavailable. You can delete all workspace data below or set SUPABASE_AUTH_SECRET_KEY for full deletion."}
        </p>
        {!profile.authDeleteAvailable && (
          <label className="inline-check" style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={workspaceOnly} onChange={e => setWorkspaceOnly(e.target.checked)} />
            <span>Delete workspace data only (Auth login remains until removed by project admin)</span>
          </label>
        )}
        <div className="button-row">
          <input className="delete-input" value={confirmDelete} onChange={e => setConfirmDelete(e.target.value)} placeholder="Type DELETE" maxLength={10} />
          <button
            type="button"
            className="secondary-button stop-button"
            disabled={busy || confirmDelete !== "DELETE" || (!profile.authDeleteAvailable && !workspaceOnly)}
            onClick={() => void deleteAccount()}
          >
            {profile.authDeleteAvailable ? "Delete account & all data" : "Delete workspace data"}
          </button>
        </div>
      </div>
    </section>
  );
}
