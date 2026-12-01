"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function AdminLoginForm() {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Sign in failed.");
      router.replace("/admin");
      router.refresh();
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Sign in failed.");
      form.reset();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      <div className="field"><label htmlFor="adminEmail">Work email</label><input id="adminEmail" name="email" type="email" autoComplete="username" required maxLength={254} /></div>
      <div className="field"><label htmlFor="adminPassword">Password</label><input id="adminPassword" name="password" type="password" autoComplete="current-password" required maxLength={200} /></div>
      {message && <p className="form-error" role="alert">{message}</p>}
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in securely"}</button>
    </form>
  );
}

export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/admin/login");
    router.refresh();
  }

  return <button className="button button-outline" onClick={logout} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>;
}

export function InviteAdminForm({ roles }: { roles: Array<{ id: string; name: string }> }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/super-admin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not invite administrator.");
      setMessage(result.message ?? "Invitation sent.");
      form.reset();
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Could not invite administrator.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="portal-form invite-form" onSubmit={submit}>
      <div className="form-grid">
        <div className="field"><label htmlFor="inviteEmail">Administrator email</label><input id="inviteEmail" name="email" type="email" required maxLength={254} /></div>
        <div className="field"><label htmlFor="inviteRole">Role</label><select id="inviteRole" name="roleId" required>{roles.filter((role) => role.name !== "super_admin").map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}</select></div>
      </div>
      {message && <p className="form-success" role="status">{message}</p>}
      <button className="button button-primary" type="submit" disabled={busy || roles.length === 0}>{busy ? "Sending invitation…" : "Invite administrator"}</button>
    </form>
  );
}
