"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  APPOINTMENT_DAILY_CAPACITY,
  APPOINTMENT_SLOT_CAPACITY,
  APPOINTMENT_SLOT_STARTS,
  getAppointmentSlotEnd,
} from "@/lib/vaccination-schedule";

type JsonRecord = Record<string, unknown>;

function formatAppointmentTime(value: unknown): string {
  const [hours, minutes] = String(value ?? "").slice(0, 5).split(":").map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return "—";
  const hour = hours % 12 || 12;
  return `${hour}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function DocumentLinks({ registrationId }: { registrationId: string }) {
  const [documents, setDocuments] = useState<Array<{ id: string; filename: string; url: string }>>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadDocuments() {
    setBusy(true);
    setNotice("");
    try {
      const result = await loadJson<{ documents: Array<{ id: string; filename: string; url: string }> }>(
        `/api/admin/registrations/${registrationId}/documents`,
      );
      setDocuments(result.documents);
      if (!result.documents.length) setNotice("No documents uploaded.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Documents could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="document-actions">
    <button className="button button-outline" type="button" onClick={() => void loadDocuments()} disabled={busy}>
      {busy ? "Loading secure links…" : "Review private documents"}
    </button>
    {notice && <small>{notice}</small>}
    {documents.map((document) => (
      <a key={document.id} href={document.url} target="_blank" rel="noreferrer">{document.filename} (expires in 60 sec)</a>
    ))}
  </div>;
}

function RegistrationHistory({ registrationId }: { registrationId: string }) {
  const [history, setHistory] = useState<JsonRecord[]>([]);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);

  async function loadHistory() {
    setOpen((value) => !value);
    if (history.length || open) return;
    try {
      const result = await loadJson<{ history: JsonRecord[] }>(`/api/admin/registrations/${registrationId}/history`);
      setHistory(result.history);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "History could not be loaded.");
    }
  }

  return <div className="document-actions">
    <button className="button button-outline" type="button" onClick={() => void loadHistory()}>Record history</button>
    {notice && <small>{notice}</small>}
    {open && history.map((entry, index) => <pre className="audit-json" key={`${String(entry.created_at)}-${index}`}>
      {new Date(String(entry.created_at)).toLocaleString("en-IN")} · {String(entry.action)}
      {"\n"}Before: {JSON.stringify(entry.before_data ?? {})}
      {"\n"}After: {JSON.stringify(entry.after_data ?? {})}
    </pre>)}
  </div>;
}

async function loadJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "The request failed.");
  return result;
}

function DateFilters({ from, to, setFrom, setTo }: {
  from: string; to: string; setFrom: (value: string) => void; setTo: (value: string) => void;
}) {
  return (
    <div className="filter-row">
      <label>From <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>To <input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </div>
  );
}

export function RegistrationsWorkspace() {
  const [records, setRecords] = useState<JsonRecord[]>([]);
  const [sessions, setSessions] = useState<Array<Record<string, string>>>([]);
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    const result = await loadJson<{ registrations: JsonRecord[] }>(`/api/admin/registrations?${query}`);
    setRecords(result.registrations);
  }

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    void loadJson<{ registrations: JsonRecord[] }>(`/api/admin/registrations?${query}`)
      .then((result) => { if (active) setRecords(result.registrations); })
      .catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Could not load records."); });
    void fetch("/api/vaccination/sessions").then((response) => response.json())
      .then((result: { sessions?: Array<Record<string, string>> }) => { if (active) setSessions(result.sessions ?? []); })
      .catch(() => { if (active) setSessions([]); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>, record: JsonRecord) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (!data.session_id) delete data.session_id;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/admin/registrations/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, version: record.version }),
      });
      const result = await response.json() as { error?: string; registration?: JsonRecord };
      if (!response.ok) throw new Error(result.error ?? "Could not save this registration.");
      setNotice("Record updated and audited.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this registration.");
    } finally {
      setBusy(false);
    }
  }

  const visible = records.filter((record) =>
    [record.id, record.full_name, record.email, record.phone].some((value) =>
      String(value ?? "").toLowerCase().includes(search.toLowerCase()),
    ),
  );

  return (
    <div>
      <div className="workspace-toolbar">
        <DateFilters from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <label>Status <select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></select></label>
        <label>Search <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, contact or reference" /></label>
        <button className="button button-outline" onClick={() => void refresh().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Refresh failed."))}>Refresh</button>
        <a className="button button-outline" href={`/api/admin/reports/vaccinations?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(status ? { status } : {}) })}`}>Download registration report</a>
      </div>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {visible.length === 0 ? <p className="empty-state">No registrations match these filters.</p> : (
        <div className="registration-cards">
          {visible.map((record) => (
            <form className="registration-edit-card" key={String(record.id)} onSubmit={(event) => void save(event, record)}>
              <div className="record-heading"><div><span className="eyebrow">REF {String(record.id).slice(0, 8).toUpperCase()}</span><strong>{String(record.status).toUpperCase()}</strong></div><small>Version {String(record.version)} · {new Date(String(record.created_at)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</small></div>
              <p className="registration-consent">
                <strong>Yellow Fever terms consent:</strong>{" "}
                {record.terms_accepted === true && record.consent_given === true
                  ? `Accepted ${String(record.accepted_terms_count)} terms · ${String(record.terms_version)} · ${record.consent_timestamp ? new Date(String(record.consent_timestamp)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "timestamp unavailable"}`
                  : "Not recorded for this registration"}
              </p>
              <div className="form-grid">
                <div className="field"><label>Name</label><input name="full_name" defaultValue={String(record.full_name ?? "")} maxLength={120} required /></div>
                <div className="field"><label>Email</label><input name="email" type="email" defaultValue={String(record.email ?? "")} maxLength={254} /></div>
                <div className="field"><label>Phone</label><input name="phone" defaultValue={String(record.phone ?? "")} maxLength={24} required /></div>
                <div className="field"><label>Status</label><select name="status" defaultValue={String(record.status)}><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></select></div>
                <div className="field"><label>Appointment session</label><select name="session_id" defaultValue={String((record.appointments as Array<{ session_id?: string }> | undefined)?.[0]?.session_id ?? "")}><option value="">Keep current session</option>{sessions.map((session) => <option key={session.session_id} value={session.session_id}>{session.session_date} {session.starts_at}</option>)}</select></div>
                <div className="field form-span"><label>Internal notes</label><textarea name="internal_notes" defaultValue={String(record.internal_notes ?? "")} maxLength={4000} rows={2} /></div>
              </div>
              <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
              <DocumentLinks registrationId={String(record.id)} />
              <RegistrationHistory registrationId={String(record.id)} />
            </form>
          ))}
        </div>
      )}
    </div>
  );
}

export function AnalyticsWorkspace() {
  const [events, setEvents] = useState<JsonRecord[]>([]);
  const [summary, setSummary] = useState({ events: 0, uniqueGroupCounts: 0 });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [path, setPath] = useState("");
  const [device, setDevice] = useState("");
  const [notice, setNotice] = useState("");
  const [metadata, setMetadata] = useState<Record<string, string>>({});

  async function refresh() {
    const query = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(path ? { path } : {}), ...(device ? { device } : {}) });
    const result = await loadJson<{ events: JsonRecord[]; summary: { events: number; uniqueGroupCounts: number } }>(`/api/admin/analytics?${query}`);
    setEvents(result.events);
    setSummary(result.summary);
  }

  useEffect(() => {
    let active = true;
    void loadJson<{ events: JsonRecord[]; summary: { events: number; uniqueGroupCounts: number } }>("/api/admin/analytics")
      .then((result) => { if (active) { setEvents(result.events); setSummary(result.summary); } })
      .catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Could not load analytics."); });
    return () => { active = false; };
  }, []);

  async function saveMetadata(id: string) {
    try {
      const parsed = JSON.parse(metadata[id] ?? "{}") as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Enter a JSON object.");
      const response = await fetch("/api/admin/analytics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, metadata: parsed }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save correction.");
      setNotice("Correction saved and added to the audit log.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save correction.");
    }
  }

  const exportQuery = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
  return (
    <div>
      <div className="workspace-toolbar">
        <DateFilters from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <label>Page path <input value={path} onChange={(event) => setPath(event.target.value)} placeholder="/about" /></label>
        <label>Device <select value={device} onChange={(event) => setDevice(event.target.value)}><option value="">All devices</option><option>mobile</option><option>tablet</option><option>desktop</option><option>unknown</option></select></label>
        <button className="button button-outline" onClick={() => void refresh().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Refresh failed."))}>Apply filters</button>
        <a className="button button-outline" href={`/api/admin/reports/visitors?${exportQuery}`}>Download visitor report</a>
      </div>
      <div className="admin-grid analytics-summary">
        <div className="admin-card"><span className="eyebrow">EVENTS</span><h2>{summary.events.toLocaleString()}</h2><p>Filtered page visits in daily aggregates</p></div>
        <div className="admin-card"><span className="eyebrow">UNIQUE GROUP COUNTS</span><h2>{summary.uniqueGroupCounts.toLocaleString()}</h2><p>Unique counts summed per page/device/location group; not a global person count</p></div>
        <div className="admin-card"><span className="eyebrow">VISIBLE EVENT ROWS</span><h2>{events.length.toLocaleString()}</h2><p>Latest filtered event rows (up to 1,000)</p></div>
      </div>
      {notice && <p className="form-success" role="status">{notice}</p>}
      <p className="portal-intro">IP addresses and pseudonymous visitor identifiers are never shown or exported. Location fields are approximate and may be empty.</p>
      <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th>Time (UTC)</th><th>Page</th><th>Approx. location</th><th>Device</th><th>Browser</th><th>Referral</th><th>Metadata correction (JSON)</th></tr></thead>
        <tbody>{events.map((event) => {
          const id = String(event.id);
          const override = JSON.stringify(event.metadata_override ?? {}, null, 2);
          return <tr key={id}>
            <td>{new Date(String(event.event_at)).toLocaleString()}</td>
            <td>{String(event.path)}</td>
            <td>{[
              event.metadata_override && typeof event.metadata_override === "object"
                ? (event.metadata_override as JsonRecord).approximate_city ?? event.approximate_city
                : event.approximate_city,
              event.metadata_override && typeof event.metadata_override === "object"
                ? (event.metadata_override as JsonRecord).approximate_state ?? event.approximate_state
                : event.approximate_state,
              event.metadata_override && typeof event.metadata_override === "object"
                ? (event.metadata_override as JsonRecord).approximate_country ?? event.approximate_country
                : event.approximate_country,
            ].filter(Boolean).join(", ") || "Not available"}</td>
            <td>{String(event.metadata_override && typeof event.metadata_override === "object" ? (event.metadata_override as JsonRecord).device_category ?? event.device_category : event.device_category)}</td>
            <td>{String(event.metadata_override && typeof event.metadata_override === "object" ? (event.metadata_override as JsonRecord).browser_name ?? event.browser_name : event.browser_name)}</td>
            <td>{String(event.metadata_override && typeof event.metadata_override === "object" ? (event.metadata_override as JsonRecord).referral_source ?? event.referral_source ?? "Direct" : event.referral_source ?? "Direct")}</td>
            <td><textarea aria-label={`Correct event metadata ${id}`} value={metadata[id] ?? override} onChange={(e) => setMetadata({ ...metadata, [id]: e.target.value })} rows={3} /><button className="button button-outline" onClick={() => void saveMetadata(id)}>Save audited correction</button></td>
          </tr>;
        })}</tbody>
      </table></div>
      {!events.length && <p className="empty-state">No events match these filters.</p>}
    </div>
  );
}

export function ContentWorkspace() {
  const [pages, setPages] = useState<JsonRecord[]>([]);
  const [announcements, setAnnouncements] = useState<JsonRecord[]>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void loadJson<{ pages: JsonRecord[]; announcements: JsonRecord[] }>("/api/admin/content")
      .then((result) => { setPages(result.pages); setAnnouncements(result.announcements); })
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not load content."));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>, page: JsonRecord) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    let body: unknown;
    try {
      body = JSON.parse(String(data.body));
    } catch {
      setNotice("Content must be valid JSON.");
      return;
    }
    const response = await fetch("/api/admin/content", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: page.id, title: data.title, body, published: data.published === "on" }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) setNotice(result.error ?? "Content could not be saved.");
    else setNotice(`Saved ${String(page.slug)}. Confirm the change through the public page before publication.`);
  }

  async function saveAnnouncement(event: FormEvent<HTMLFormElement>, announcement?: JsonRecord) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const response = await fetch("/api/admin/content", {
      method: announcement ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...data,
        ...(announcement ? { id: announcement.id, kind: "announcement" } : {}),
        published: data.published === "on",
        starts_at: data.starts_at || null,
        ends_at: data.ends_at || null,
      }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) setNotice(result.error ?? "Announcement could not be saved.");
    else {
      setNotice("Announcement saved and audited.");
      const current = await loadJson<{ pages: JsonRecord[]; announcements: JsonRecord[] }>("/api/admin/content");
      setPages(current.pages);
      setAnnouncements(current.announcements);
    }
  }

  return <div>{notice && <p className="form-success" role="status">{notice}</p>}
    {pages.map((page) => <form className="registration-edit-card" key={String(page.id)} onSubmit={(event) => void save(event, page)}>
      <span className="eyebrow">{String(page.slug).toUpperCase()}</span>
      <div className="field"><label>Title</label><input name="title" defaultValue={String(page.title)} maxLength={180} required /></div>
      <div className="field"><label>Page content JSON</label><textarea name="body" defaultValue={JSON.stringify(page.body, null, 2)} rows={8} required /></div>
      <label className="checkbox-field"><input type="checkbox" name="published" defaultChecked={page.published === true} /> Published</label>
      <button className="button button-primary" type="submit">Save content</button>
    </form>)}
    <h2 className="admin-section-heading">Announcements</h2>
    <form className="registration-edit-card" onSubmit={(event) => void saveAnnouncement(event)}>
      <h3>Create announcement</h3>
      <div className="field"><label>Title</label><input name="title" maxLength={180} required /></div>
      <div className="field"><label>Message</label><textarea name="body" maxLength={10000} rows={4} required /></div>
      <div className="form-grid"><div className="field"><label>Starts (optional)</label><input name="starts_at" type="datetime-local" /></div><div className="field"><label>Ends (optional)</label><input name="ends_at" type="datetime-local" /></div></div>
      <label className="checkbox-field"><input name="published" type="checkbox" /> <span>Publish immediately</span></label>
      <button className="button button-primary" type="submit">Create announcement</button>
    </form>
    {announcements.map((announcement) => <form className="registration-edit-card" key={String(announcement.id)} onSubmit={(event) => void saveAnnouncement(event, announcement)}>
      <div className="field"><label>Title</label><input name="title" defaultValue={String(announcement.title)} maxLength={180} required /></div>
      <div className="field"><label>Message</label><textarea name="body" defaultValue={String(announcement.body)} maxLength={10000} rows={4} required /></div>
      <div className="form-grid"><div className="field"><label>Starts (optional)</label><input name="starts_at" type="datetime-local" defaultValue={announcement.starts_at ? new Date(String(announcement.starts_at)).toISOString().slice(0, 16) : ""} /></div><div className="field"><label>Ends (optional)</label><input name="ends_at" type="datetime-local" defaultValue={announcement.ends_at ? new Date(String(announcement.ends_at)).toISOString().slice(0, 16) : ""} /></div></div>
      <label className="checkbox-field"><input name="published" type="checkbox" defaultChecked={announcement.published === true} /> <span>Published</span></label>
      <button className="button button-outline" type="submit">Save announcement</button>
    </form>)}
  </div>;
}

export function FeedbackWorkspace() {
  const [items, setItems] = useState<JsonRecord[]>([]);
  const [notice, setNotice] = useState("");
  async function refresh() {
    const result = await loadJson<{ feedback: JsonRecord[] }>("/api/admin/feedback");
    setItems(result.feedback);
  }
  useEffect(() => {
    let active = true;
    void loadJson<{ feedback: JsonRecord[] }>("/api/admin/feedback")
      .then((result) => { if (active) setItems(result.feedback); })
      .catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Could not load feedback."); });
    return () => { active = false; };
  }, []);

  async function update(id: string, status: string) {
    const response = await fetch("/api/admin/feedback", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) setNotice(result.error ?? "Could not update status.");
    else { setNotice("Feedback status updated."); await refresh(); }
  }

  return <div>{notice && <p className="form-success" role="status">{notice}</p>}
    {!items.length ? <p className="empty-state">No feedback items found.</p> : <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th>Received</th><th>Topic</th><th>Message</th><th>Contact</th><th>Status</th></tr></thead>
      <tbody>{items.map((item) => <tr key={String(item.id)}>
        <td>{new Date(String(item.created_at)).toLocaleString("en-IN")}</td><td>{String(item.category)}</td><td>{String(item.message)}</td>
        <td>{String(item.name ?? "")}<br />{String(item.email ?? "")}</td>
        <td><select value={String(item.status)} onChange={(event) => void update(String(item.id), event.target.value)}><option value="new">New</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option></select></td>
      </tr>)}</tbody>
    </table></div>}
  </div>;
}

export function AuditWorkspace() {
  const [logs, setLogs] = useState<JsonRecord[]>([]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    void loadJson<{ logs: JsonRecord[] }>("/api/admin/audit")
      .then((result) => setLogs(result.logs))
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not load audit logs."));
  }, []);
  return <div>{notice && <p className="form-error" role="alert">{notice}</p>}
    {!logs.length ? <p className="empty-state">No audit records are available.</p> : <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Record</th><th>Change summary</th></tr></thead>
      <tbody>{logs.map((log) => <tr key={String(log.id)}><td>{new Date(String(log.created_at)).toLocaleString("en-IN")}</td><td>{String(log.actor_id ?? "System")}</td><td>{String(log.action)}</td><td>{String(log.entity_type)} · {String(log.entity_id ?? "")}</td><td><pre className="audit-json">{JSON.stringify(log.after_data ?? {}, null, 2)}</pre></td></tr>)}</tbody>
    </table></div>}
  </div>;
}

export function RolePermissionsWorkspace({ roles }: { roles: Array<{ id: string; name: string; permissions: Record<string, boolean>; is_super_admin: boolean }> }) {
  const [notice, setNotice] = useState("");
  const permissionNames = [
    "content:read", "content:write", "registrations:read", "registrations:write",
    "analytics:read", "analytics:write", "feedback:read", "audit:read",
    "reports:export", "admins:manage", "settings:manage",
  ];

  async function save(event: FormEvent<HTMLFormElement>, role: { id: string; permissions: Record<string, boolean> }) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const permissions = Object.fromEntries(permissionNames.map((permission) => [permission, values.get(permission) === "on"]));
    const response = await fetch("/api/super-admin/roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roleId: role.id, permissions }),
    });
    const result = await response.json() as { error?: string; message?: string };
    setNotice(response.ok ? "Role permissions updated and audited." : result.error ?? "Could not update role.");
  }

  return <div>{notice && <p className="form-success" role="status">{notice}</p>}
    {roles.filter((role) => !role.is_super_admin).map((role) => <form className="registration-edit-card" key={role.id} onSubmit={(event) => void save(event, role)}>
      <h3>{role.name}</h3>
      <div className="permission-grid">{permissionNames.map((permission) => <label className="checkbox-field" key={permission}>
        <input type="checkbox" name={permission} defaultChecked={role.permissions[permission] === true} />
        <span>{permission}</span>
      </label>)}</div>
      <button className="button button-primary" type="submit">Save role permissions</button>
    </form>)}
  </div>;
}

export function SiteSettingsWorkspace({ settings }: { settings: Array<{ key: string; value: Record<string, unknown> }> }) {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const values = Object.fromEntries(settings.map(({ key, value }) => [key, value]));
  const booking = values.booking ?? { enabled: false };
  const analytics = values.analytics ?? { enabled: true, geolocation_enabled: false };
  const retention = values.retention ?? { visitor_events_days: 365, feedback_days: 365, cancelled_registration_days: 365 };

  async function save(key: string, value: Record<string, unknown>) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/super-admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value }),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update settings.");
      setNotice(result.message ?? "Setting updated.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update settings.");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    {notice && <p className="form-success" role="status">{notice}</p>}
    <div className="registration-edit-card">
      <h3>Booking availability</h3>
      <p className="portal-intro">Enabling this permits public registrations. Confirm staff, legal and operational readiness first.</p>
      <label className="checkbox-field"><input type="checkbox" checked={booking.enabled === true} onChange={(event) => void save("booking", { enabled: event.target.checked })} disabled={busy} /> <span>Allow new Yellow Fever registrations</span></label>
    </div>
    <div className="registration-edit-card">
      <h3>Analytics</h3>
      <label className="checkbox-field"><input type="checkbox" checked={analytics.enabled === true} onChange={(event) => void save("analytics", { ...analytics, enabled: event.target.checked, geolocation_enabled: false })} disabled={busy} /> <span>Allow consent-based visitor analytics</span></label>
      <p className="portal-intro">Country/state/city inference remains disabled; no IP geolocation vendor is configured.</p>
    </div>
    <form className="registration-edit-card" onSubmit={(event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void save("retention", {
        visitor_events_days: Number(data.visitor_events_days),
        feedback_days: Number(data.feedback_days),
        cancelled_registration_days: Number(data.cancelled_registration_days),
      });
    }}>
      <h3>Data retention periods</h3>
      <div className="form-grid">
        {(["visitor_events_days", "feedback_days", "cancelled_registration_days"] as const).map((field) => <div className="field" key={field}>
          <label htmlFor={field}>{field.replaceAll("_", " ")}</label>
          <input id={field} name={field} type="number" min={30} max={3650} defaultValue={Number(retention[field] ?? 365)} required />
        </div>)}
      </div>
      <p className="portal-intro">Visitor-event and feedback cleanup can be scheduled separately. Registration retention remains manual until hospital policy and regulatory requirements are approved.</p>
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save retention policy"}</button>
    </form>
  </div>;
}

export function StaffRoleEditor({ profiles, roles }: {
  profiles: Array<{ id: string; display_name: string; role_id: string | null }>;
  roles: Array<{ id: string; name: string }>;
}) {
  const [notice, setNotice] = useState("");
  async function update(userId: string, roleId: string) {
    const response = await fetch("/api/super-admin/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, roleId }),
    });
    const result = await response.json() as { error?: string; message?: string };
    setNotice(response.ok ? result.message ?? "Role updated." : result.error ?? "Could not update role.");
  }

  return <div>{notice && <p className="form-success" role="status">{notice}</p>}
    <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th>User ID</th><th>Display name</th><th>Role</th></tr></thead>
      <tbody>{profiles.map((profile) => <tr key={profile.id}>
        <td>{profile.id}</td><td>{profile.display_name || "—"}</td>
        <td><select value={profile.role_id ?? ""} onChange={(event) => void update(profile.id, event.target.value)}>
          <option value="" disabled>Unassigned</option>
          {roles.filter((role) => role.name !== "super_admin").map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}
        </select></td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}

function currentCalendarMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

function monthDateRange(month: string): { from: string; to: string } {
  const [year, value] = month.split("-").map(Number);
  return {
    from: `${month}-01`,
    to: `${month}-${String(new Date(Date.UTC(year, value, 0)).getUTCDate()).padStart(2, "0")}`,
  };
}

export function SessionsWorkspace() {
  const [sessions, setSessions] = useState<JsonRecord[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(currentCalendarMonth);
  const [search, setSearch] = useState("");
  const range = monthDateRange(month);
  const indiaNow = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => indiaNow.find((item) => item.type === type)?.value ?? "";
  const todayInIndia = `${part("year")}-${part("month")}-${part("day")}`;
  const timeInIndia = `${part("hour")}:${part("minute")}`;

  async function refresh() {
    const result = await loadJson<{ sessions: JsonRecord[] }>(`/api/admin/sessions?from=${range.from}&to=${range.to}`);
    setSessions(result.sessions);
  }

  useEffect(() => {
    let active = true;
    void loadJson<{ sessions: JsonRecord[] }>(`/api/admin/sessions?from=${range.from}&to=${range.to}`)
      .then((result) => { if (active) setSessions(result.sessions); })
      .catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Could not load sessions."); });
    return () => { active = false; };
  }, [range.from, range.to]);

  async function submit(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/sessions", {
        method: id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          confirmedSource: data.confirmedSource === "on",
          ...(id ? { id } : {}),
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save appointment session.");
      setNotice("Appointment session saved and audited.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save appointment session.");
    } finally {
      setBusy(false);
    }
  }

  const appointments: Array<JsonRecord & { sessionDate: string; sessionTime: string }> = sessions.flatMap((session) =>
    ((session.appointments as JsonRecord[] | undefined) ?? []).map((appointment) => ({
      ...appointment,
      sessionDate: String(session.session_date),
      sessionTime: String(session.session_time ?? session.starts_at),
    })),
  );
  const confirmedCount = appointments.filter((appointment) => appointment.status === "confirmed").length;
  const cancelledCount = appointments.filter((appointment) => appointment.status === "cancelled").length;
  const bookedCount = sessions.reduce((total, session) => total + Number(session.booked_count ?? 0), 0);
  const dailyCapacity = new Map<string, { booked: number; remainingWindows: number }>();
  for (const session of sessions) {
    const date = String(session.session_date);
    const current = dailyCapacity.get(date) ?? { booked: 0, remainingWindows: 0 };
    const sessionBookings = Number(session.booked_count ?? 0);
    current.booked += sessionBookings;
    const startsAt = String(session.starts_at ?? "").slice(0, 5);
    const isWindow = APPOINTMENT_SLOT_STARTS.some((value) => value === startsAt);
    const isFuture = date > todayInIndia || (date === todayInIndia && startsAt > timeInIndia);
    if (isWindow && isFuture && session.active === true && session.status !== "cancelled") {
      current.remainingWindows += Math.max(0, Number(session.capacity ?? APPOINTMENT_SLOT_CAPACITY) - sessionBookings);
    }
    dailyCapacity.set(date, current);
  }
  const remainingSlots = [...dailyCapacity.values()].reduce(
    (total, day) => total + Math.min(Math.max(0, APPOINTMENT_DAILY_CAPACITY - day.booked), day.remainingWindows),
    0,
  );
  const scheduledSessions = sessions.filter((session) =>
    APPOINTMENT_SLOT_STARTS.some((value) => value === String(session.starts_at ?? "").slice(0, 5)),
  );
  const legacySessions = sessions.filter((session) =>
    ((session.appointments as JsonRecord[] | undefined) ?? []).length > 0 &&
    !APPOINTMENT_SLOT_STARTS.some((value) => value === String(session.starts_at ?? "").slice(0, 5)),
  );
  const fullSessions = scheduledSessions.filter((session) => session.status === "full").length;
  const filteredAppointments = appointments.filter((appointment) => {
    const registration = appointment.vaccination_registrations as JsonRecord | undefined;
    return [
      registration?.full_name,
      registration?.phone,
      appointment.registration_number,
    ].some((value) => String(value ?? "").toLowerCase().includes(search.toLowerCase()));
  });

  return <div>
    {notice && <p className="form-success" role="status">{notice}</p>}
    <div className="workspace-toolbar">
      <label>Monthly report <input type="month" value={month} onChange={(event) => setMonth(event.currentTarget.value)} /></label>
      <label>Search patient, mobile or registration number <input value={search} onChange={(event) => setSearch(event.currentTarget.value)} /></label>
      <a className="button button-outline" href={`/api/admin/reports/appointments?from=${range.from}&to=${range.to}`}>Export monthly appointments</a>
      <button className="button button-outline" type="button" onClick={() => void refresh().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Refresh failed."))}>Refresh</button>
    </div>
    <div className="admin-grid appointment-summary">
      <article className="admin-card"><h2>{scheduledSessions.length}</h2><p>Time windows in {month}</p></article>
      <article className="admin-card"><h2>{confirmedCount}</h2><p>Confirmed bookings</p></article>
      <article className="admin-card"><h2>{cancelledCount}</h2><p>Cancelled bookings</p></article>
      <article className="admin-card"><h2>{remainingSlots}</h2><p>Remaining slots · {bookedCount} booked</p></article>
      <article className="admin-card"><h2>{fullSessions}</h2><p>Fully booked time windows</p></article>
    </div>
    <form className="registration-edit-card" onSubmit={(event) => void submit(event)}>
      <h3>Create appointment time window</h3>
      <div className="form-grid">
        <div className="field"><label>Date</label><input name="session_date" type="date" required /></div>
        <div className="field"><label>Appointment window</label><select name="starts_at" required>{APPOINTMENT_SLOT_STARTS.map((start) => {
          const end = getAppointmentSlotEnd(start) ?? "";
          return <option key={start} value={start}>{formatAppointmentTime(start)}–{formatAppointmentTime(end)}</option>;
        })}</select></div>
        <div className="field"><label>Window capacity</label><input value={`${APPOINTMENT_SLOT_CAPACITY} patients · ${APPOINTMENT_DAILY_CAPACITY} maximum per day`} readOnly /></div>
      </div>
      <input type="hidden" name="capacity" value={APPOINTMENT_SLOT_CAPACITY} />
      <label className="checkbox-field"><input name="active" type="hidden" value="false" /><input name="active" type="checkbox" defaultChecked /> <span>Available for booking</span></label>
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Create time window"}</button>
    </form>
    <h2 className="admin-section-heading">Scheduled time windows</h2>
    {scheduledSessions.length === 0 && legacySessions.length === 0 ? <p className="empty-state">No appointment windows are scheduled for this month.</p> : [...scheduledSessions, ...legacySessions].map((session) => {
      const sessionBookings = (session.appointments as JsonRecord[] | undefined) ?? [];
      const active = session.active === true && session.status !== "cancelled";
      const sessionTime = String(session.starts_at ?? "");
      const isWindow = APPOINTMENT_SLOT_STARTS.some((value) => value === sessionTime.slice(0, 5));
      if (!isWindow) return <article className="registration-edit-card" key={String(session.id)}>
        <div className="record-heading">
          <strong>{String(session.session_date)} · {formatAppointmentTime(sessionTime)}</strong>
          <small>{sessionBookings.length} existing booking record(s) · legacy time</small>
        </div>
        <p>This older appointment time is preserved for existing records and is not bookable. Use registration management to reschedule any affected patient.</p>
        {sessionBookings.length > 0 && <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Registration number</th><th>Patient</th><th>Mobile</th><th>Status</th></tr></thead>
          <tbody>{sessionBookings.map((appointment) => {
            const registration = appointment.vaccination_registrations as JsonRecord | undefined;
            return <tr key={String(appointment.id)}>
              <td>{String(appointment.registration_number ?? "—")}</td>
              <td>{String(registration?.full_name ?? "—")}</td>
              <td>{String(registration?.phone ?? "—")}</td>
              <td>{String(appointment.status)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      </article>;
      return <form className="registration-edit-card" key={`${String(session.id)}-${String(session.status)}`} onSubmit={(event) => void submit(event, String(session.id))}>
        <div className="record-heading">
          <strong>{String(session.session_date)} · {formatAppointmentTime(sessionTime)}–{formatAppointmentTime(session.ends_at)}</strong>
          <small>{Number(session.booked_count ?? 0)}/{Number(session.capacity ?? APPOINTMENT_SLOT_CAPACITY)} booked · {Number(dailyCapacity.get(String(session.session_date))?.booked ?? 0) >= APPOINTMENT_DAILY_CAPACITY ? "daily limit reached" : String(session.status)}</small>
        </div>
        <input type="hidden" name="session_date" value={String(session.session_date)} />
        <input type="hidden" name="capacity" value={APPOINTMENT_SLOT_CAPACITY} />
        <input type="hidden" name="starts_at" value={sessionTime.slice(0, 5)} />
        <label className="checkbox-field"><input name="active" type="hidden" value="false" /><input name="active" type="checkbox" defaultChecked={active} /> <span>Open for new bookings</span></label>
        <button className="button button-outline" type="submit" disabled={busy}>Save session status</button>
        {sessionBookings.length > 0 && <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Registration number</th><th>Patient</th><th>Mobile</th><th>Status</th></tr></thead>
          <tbody>{sessionBookings.filter((appointment) => {
            const registration = appointment.vaccination_registrations as JsonRecord | undefined;
            return [registration?.full_name, registration?.phone, appointment.registration_number]
              .some((value) => String(value ?? "").toLowerCase().includes(search.toLowerCase()));
          }).map((appointment) => {
            const registration = appointment.vaccination_registrations as JsonRecord | undefined;
            return <tr key={String(appointment.id)}>
              <td>{String(appointment.registration_number ?? "—")}</td>
              <td>{String(registration?.full_name ?? "—")}</td>
              <td>{String(registration?.phone ?? "—")}</td>
              <td>{String(appointment.status)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      </form>;
    })}
    {search && <section>
      <h2 className="admin-section-heading">Matching appointment records</h2>
      {filteredAppointments.length === 0 ? <p className="empty-state">No appointments match this search.</p> : (
      <p>{filteredAppointments.length} matching appointments are shown in the session tables above.</p>
      )}
    </section>}
  </div>;
}

export function HolidayCalendarWorkspace() {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [holidays, setHolidays] = useState<JsonRecord[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const result = await loadJson<{ holidays: JsonRecord[] }>(`/api/admin/holidays?year=${year}`);
    setHolidays(result.holidays);
  }

  useEffect(() => {
    let active = true;
    void loadJson<{ holidays: JsonRecord[] }>(`/api/admin/holidays?year=${year}`)
      .then((result) => { if (active) setHolidays(result.holidays); })
      .catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Holiday dates could not be loaded."); });
    return () => { active = false; };
  }, [year]);

  async function saveHoliday(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, ...(id ? { id } : {}) }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Holiday could not be saved.");
      setNotice("Holiday or hospital closure saved. Existing registrations were not changed.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Holiday could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function importHolidays(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/holidays", { method: "POST", body: new FormData(event.currentTarget) });
      const result = await response.json() as { error?: string; importedCount?: number };
      if (!response.ok) throw new Error(result.error ?? "Holiday list could not be imported.");
      setNotice(`Imported ${result.importedCount ?? 0} official general holiday entries.`);
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Holiday list could not be imported.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteHoliday(id: string) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Holiday could not be removed.");
      setNotice("Holiday entry removed.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Holiday could not be removed.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="holiday-admin-section">
    <h2 className="admin-section-heading">Karnataka government holidays and hospital closures</h2>
    <p className="portal-intro">No proposed or unofficial dates are preloaded. Import only dates checked against the final Karnataka Government DPAR general holiday notification. Restricted holidays are not imported as general holidays. An import adds or updates entries; it does not delete existing records.</p>
    {notice && <p className="form-success" role="status">{notice}</p>}
    <label className="field">Calendar year <input type="number" min={2000} max={9999} value={year} onChange={(event) => setYear(event.currentTarget.value)} /></label>
    <form className="registration-edit-card" onSubmit={(event) => void importHolidays(event)}>
      <h3>Import official DPAR holiday calendar (CSV)</h3>
      <p className="field-hint">CSV columns: <code>date,holiday_name</code>; dates must use YYYY-MM-DD. Add only general holidays from the final official notification.</p>
      <div className="field"><label htmlFor="holidayCsv">CSV file *</label><input id="holidayCsv" name="file" type="file" accept=".csv,text/csv" required /></div>
      <input type="hidden" name="calendarYear" value={year} />
      <div className="field"><label htmlFor="holidaySource">Official notification reference or URL *</label><input id="holidaySource" name="sourceNotification" required maxLength={500} placeholder="DPAR notification number and publication date" /></div>
      <label className="checkbox-field"><input name="confirmedOfficial" type="checkbox" required /><span>I checked these dates against the final official Karnataka Government DPAR general holiday notification.</span></label>
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Importing…" : "Import holiday CSV"}</button>
    </form>
    <form className="registration-edit-card" onSubmit={(event) => void saveHoliday(event)}>
      <h3>Add a local hospital closure or verified holiday</h3>
      <div className="form-grid">
        <div className="field"><label>Date *</label><input name="holiday_date" type="date" required /></div>
        <div className="field"><label>Name *</label><input name="holiday_name" required maxLength={200} /></div>
        <div className="field"><label>Type</label><select name="holiday_type" defaultValue="local_closure"><option value="local_closure">Local hospital closure</option><option value="general">Official general holiday</option></select></div>
        <div className="field"><label>Source or notification *</label><input name="source_notification" required maxLength={500} placeholder="Hospital notice or DPAR notification reference" /></div>
      </div>
      <label className="checkbox-field"><input name="confirmedSource" type="checkbox" required /><span>I verified this date against the cited official notification or authorized hospital closure notice.</span></label>
      <button className="button button-outline" type="submit" disabled={busy}>Add closure date</button>
    </form>
    <h3>Holiday dates for {year}</h3>
    {holidays.length === 0 ? <p className="empty-state">No official holidays or hospital closures have been entered for this year.</p> : holidays.map((holiday) => (
      <form className="registration-edit-card" key={String(holiday.id)} onSubmit={(event) => void saveHoliday(event, String(holiday.id))}>
        <div className="form-grid">
          <div className="field"><label>Date</label><input name="holiday_date" type="date" defaultValue={String(holiday.holiday_date)} required /></div>
          <div className="field"><label>Name</label><input name="holiday_name" defaultValue={String(holiday.holiday_name)} required maxLength={200} /></div>
          <div className="field"><label>Type</label><select name="holiday_type" defaultValue={String(holiday.holiday_type)}><option value="general">Official general holiday</option><option value="local_closure">Local hospital closure</option></select></div>
          <div className="field"><label>Source</label><input name="source_notification" defaultValue={String(holiday.source_notification)} required maxLength={500} /></div>
        </div>
        <label className="checkbox-field"><input name="confirmedSource" type="checkbox" required /><span>I verified this date against the cited official notification or authorized hospital closure notice.</span></label>
        <div className="terms-actions">
          <button className="button button-outline" type="submit" disabled={busy}>Save changes</button>
          <button className="button button-outline" type="button" disabled={busy} onClick={() => void deleteHoliday(String(holiday.id))}>Remove date</button>
        </div>
      </form>
    ))}
  </section>;
}
