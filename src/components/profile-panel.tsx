"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Camera, KeyRound, LogOut, Mail, ShieldAlert, Trash2, User } from "lucide-react";

export type UserProfileDto = {
  fullName: string | null;
  email: string | null;
  avatarData: string | null;
  handle: string;
  kind: "demo" | "product";
  createdAt: string;
  needsProfileCompletion: boolean;
  authDeleteAvailable: boolean;
};

export function ProfileAvatarBadge({ profile, size = 34 }: { profile: UserProfileDto | null; size?: number }) {
  const initial = (profile?.fullName?.trim() || profile?.email?.trim() || "U").slice(0, 1).toUpperCase();
  if (profile?.avatarData) {
    return (
      // Data URI avatar validated server-side (PNG/JPEG/WebP <= 180 KB)
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={profile.avatarData}
        alt={profile.fullName ?? "User avatar"}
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
        <strong>Complete your profile</strong>
        <p className="muted">Add your full name once to finish setting up your workspace. All existing missions and agents are preserved.</p>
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
        <h2>Profile</h2>
        <p className="muted">Demo guest sessions do not store personal user profiles. Create a workspace account to manage your profile.</p>
      </section>
    );
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName }),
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
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 180_000) { setError("Profile image must be under 180 KB (PNG, JPEG, or WebP)."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/profile/avatar", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? String(data.error ?? "Upload failed").replaceAll("_", " "));
      onProfileChange(data.profile);
      setNotice("Profile picture updated.");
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
      setNotice("Verification email sent to confirm your new email address.");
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
          <h2><User size={20} style={{ display: "inline", marginRight: 8 }} />Profile & Account</h2>
          <p className="muted">Manage your identity, picture, email verification, password, and account lifecycle.</p>
        </div>
        <button type="button" className="secondary-button" onClick={onLogout}><LogOut size={15} /> Sign out</button>
      </div>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      <div className="connections-layout">
        <div className="panel-card stack-gap">
          <div className="profile-header-row">
            <ProfileAvatarBadge profile={profile} size={72} />
            <div>
              <h3>{profile.fullName || "Unnamed User"}</h3>
              <p className="muted">{profile.email || profile.handle}</p>
              <small className="muted">Member since {new Date(profile.createdAt).toLocaleDateString()}</small>
            </div>
          </div>
          <div className="button-row">
            <label className="secondary-button file-import">
              <Camera size={15} /> {profile.avatarData ? "Replace picture" : "Upload picture"}
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => void uploadAvatar(e)} />
            </label>
            {profile.avatarData && (
              <button type="button" className="compact-button danger" disabled={busy} onClick={() => void removeAvatar()}>
                <Trash2 size={14} /> Remove
              </button>
            )}
          </div>
          <small className="muted">PNG, JPEG, or WebP under 180 KB. Verified via file magic bytes server-side.</small>

          <form className="connector-form" onSubmit={saveName}>
            <label htmlFor="prof-name">Full name</label>
            <input id="prof-name" required minLength={2} maxLength={100} value={fullName} onChange={e => setFullName(e.target.value)} />
            <button type="submit" className="primary-button" disabled={busy}>Save full name</button>
          </form>
        </div>

        <div className="stack-gap">
          <form className="panel-card connector-form" style={{ margin: 0 }} onSubmit={submitEmailChange}>
            <h3><Mail size={16} /> Change email address</h3>
            <p className="muted">Current: <strong>{profile.email ?? "Unknown"}</strong>. Supabase sends a verification link to confirm the new address.</p>
            <label htmlFor="prof-new-email">New email address</label>
            <input id="prof-new-email" type="email" required value={newEmail} onChange={e => setNewEmail(e.target.value)} />
            <label htmlFor="prof-email-pw">Current password</label>
            <input id="prof-email-pw" type="password" required minLength={12} value={emailPw} onChange={e => setEmailPw(e.target.value)} autoComplete="current-password" />
            <button type="submit" className="secondary-button" disabled={busy}>Request email change</button>
          </form>

          <form className="panel-card connector-form" style={{ margin: 0 }} onSubmit={submitPasswordChange}>
            <h3><KeyRound size={16} /> Change password</h3>
            <label htmlFor="prof-cur-pw">Current password</label>
            <input id="prof-cur-pw" type="password" required minLength={12} value={curPw} onChange={e => setCurPw(e.target.value)} autoComplete="current-password" />
            <label htmlFor="prof-new-pw">New password (12+ chars)</label>
            <input id="prof-new-pw" type="password" required minLength={12} maxLength={128} value={newPw} onChange={e => setNewPw(e.target.value)} autoComplete="new-password" />
            <button type="submit" className="secondary-button" disabled={busy}>Update password</button>
          </form>
        </div>
      </div>

      <div className="panel-card danger-zone">
        <h3><ShieldAlert size={17} /> Delete account</h3>
        <p className="muted">
          {profile.authDeleteAvailable
            ? "Deletes your Supabase Auth login AND all workspace missions, agents, connections, and encrypted keys permanently."
            : "SUPABASE_AUTH_SECRET_KEY is not configured on this server, so automatic deletion of the Supabase Auth login is currently unavailable. You may delete all workspace data below or configure SUPABASE_AUTH_SECRET_KEY for full account deletion."}
        </p>
        {!profile.authDeleteAvailable && (
          <label className="inline-check" style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={workspaceOnly} onChange={e => setWorkspaceOnly(e.target.checked)} />
            <span>I understand — delete workspace data only (leave Auth login intact until deleted by admin)</span>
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
