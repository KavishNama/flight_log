import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpDown, BadgeCheck, BookOpen,
  ChartNoAxesCombined, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
  Clock3, Eye, LogOut, Plus, Plane, Printer, Search, ShieldCheck, Trash2, UserRound, X,
} from "lucide-react";

const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const emptyFlight = (pilotName = "") => ({
  flight_date: localToday(),
  aircraft_type: "", aircraft_number: "", pilot_name: pilotName, co_pilot: "",
  mission: "", total_hours: 0, single_day: 0, single_night: 0,
  multi_day: 0, multi_night: 0, deck_landing_day: 0, deck_landing_night: 0,
  instrument_simulated: 0, instrument_actual: 0,
  landings_day: 0, landings_night: 0, instrument_approaches: 0,
});
const fields = [
  ["single_day", "Single engine · Day"], ["single_night", "Single engine · Night"],
  ["multi_day", "Multi engine · Day"], ["multi_night", "Multi engine · Night"],
  ["deck_landing_day", "Deck landing · Day"], ["deck_landing_night", "Deck landing · Night"],
  ["instrument_simulated", "Instrument · Simulated"], ["instrument_actual", "Instrument · Actual"],
];
const logColumns = [
  ["id", "Entry ID", "text"],
  ["flight_date", "Date", "date"],
  ["username", "Pilot account", "text"],
  ["unit", "Unit", "text"],
  ["aircraft_type", "Aircraft type", "text"],
  ["aircraft_number", "Aircraft no.", "text"],
  ["pilot_name", "Pilot", "text"],
  ["co_pilot", "Co-pilot", "text"],
  ["mission", "Mission", "text"],
  ["total_hours", "Total hours", "number"],
  ...fields.map(([key, label]) => [key, label, "number"]),
  ["landings_day", "Day landings", "number"],
  ["landings_night", "Night landings", "number"],
  ["instrument_approaches", "Instrument approaches", "number"],
  ["status", "Review status", "text"],
  ["review_comment", "Review comment", "text"],
  ["submitted_at", "Submitted at", "date"],
  ["reviewed_at", "Reviewed at", "date"],
  ["reviewed_by", "Reviewer ID", "number"],
  ["created_at", "Created at", "date"],
];
const hours = (value) => Number(value || 0).toFixed(1);
const prettyDate = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
  day: "2-digit", month: "short", year: "numeric",
});

function App() {
  const [token, setToken] = useState(localStorage.getItem("ledger-token") || "");
  const [user, setUser] = useState(null);
  const [page, setPage] = useState("login");
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState(null);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [settings, setSettings] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);
  const [backups, setBackups] = useState([]);
  const [currency, setCurrency] = useState(null);
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [selectedPilotId, setSelectedPilotId] = useState(null);
  const [form, setForm] = useState(emptyFlight());
  const [editing, setEditing] = useState(null);
  const [editingStatus, setEditingStatus] = useState(null);
  const [returnPage, setReturnPage] = useState("ledger");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const api = async (path, options = {}) => {
    const response = await fetch(`/api${path}`, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.detail || "Something went wrong");
      error.status = response.status;
      throw error;
    }
    return data;
  };

  const refresh = async (account = user) => {
    if (!account) return;
    const [list, adminData] = await Promise.all([
      api("/entries"),
      account.is_admin ? api("/admin/summary") : Promise.resolve(null),
    ]);
    setEntries(list);
    setSummary(adminData);
    if (account.is_admin) {
      const [queue, policy, auditLog, backupList] = await Promise.all([
        api("/admin/review"),
        api("/admin/settings"),
        api("/admin/audit?limit=100"),
        api("/admin/backups"),
      ]);
      setReviewQueue(queue);
      setSettings(policy);
      setAuditEvents(auditLog);
      setBackups(backupList);
      setCurrency(null);
    } else {
      setCurrency(await api("/pilots/me/currency"));
      setReviewQueue([]);
      setSummary(null);
    }
  };

  useEffect(() => {
    if (!token) {
      setUser(null);
      api("/auth/policy").then((policy) => setRegistrationEnabled(policy.registration_enabled)).catch(() => {});
      return;
    }
    api("/auth/me")
      .then(async (account) => {
        setUser(account);
        setPage("ledger");
        await refresh(account);
      })
      .catch(() => {
        localStorage.removeItem("ledger-token");
        setUser(null);
        setToken("");
      });
  }, [token]);

  const totalHours = useMemo(() => entries.reduce((sum, item) => sum + item.total_hours, 0), [entries]);
  const selectedPilot = summary?.pilots.find((pilot) => pilot.id === selectedPilotId) || null;
  const pilotEntries = selectedPilot
    ? entries.filter((entry) => entry.user_id === selectedPilot.id)
    : [];

  const signIn = async (event, mode) => {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    const data = new FormData(event.currentTarget);
    try {
      const result = await api(`/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify({
          username: data.get("username"),
          password: data.get("password"),
          ...(data.get("otp") ? { otp: data.get("otp") } : {}),
        }),
      });
      setMfaRequired(false);
      localStorage.setItem("ledger-token", result.token);
      setUser(result.user);
      setPage("ledger");
      setNotice("");
      setToken(result.token);
    } catch (error) {
      if (error.status === 428) setMfaRequired(true);
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    try { await api("/auth/logout", { method: "POST" }); } catch { /* local logout still applies */ }
    localStorage.removeItem("ledger-token");
    setToken("");
    setUser(null);
    setPage("login");
    setNotice("");
    setEntries([]);
    setSummary(null);
    setCurrency(null);
    setReviewQueue([]);
    setSettings(null);
    setAuditEvents([]);
    setBackups([]);
    setSelectedPilotId(null);
  };

  const saveEntry = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const action = event.nativeEvent.submitter?.value || "draft";
      const payload = { ...form };
      if (editing && editingStatus === "approved") {
        const reason = window.prompt("Explain why this approved record needs correction (minimum 3 characters):");
        if (!reason || reason.trim().length < 3) {
          setNotice("A correction reason is required.");
          return;
        }
        payload.correction_reason = reason.trim();
      }
      const saved = await api(editing ? `/entries/${editing}` : "/entries", {
        method: editing ? "PUT" : "POST", body: JSON.stringify(payload),
      });
      if (action === "submit" && ["draft", "needs_changes"].includes(saved.status)) {
        await api(`/entries/${saved.id}/submit`, { method: "POST" });
      }
      setForm(emptyFlight(user?.display_name || ""));
      setEditing(null);
      setEditingStatus(null);
      setPage(returnPage);
      setNotice(action === "submit" ? "Flight record submitted for review." : "Flight record saved as a draft.");
      await refresh();
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (entry) => {
    setEditing(entry.id);
    const { id, user_id, username, created_at, ...values } = entry;
    delete values.status;
    delete values.submitted_at;
    delete values.reviewed_at;
    setForm(values);
    setReturnPage(page);
    setEditingStatus(entry.status);
    setPage("entry");
    setNotice("");
  };

  const removeEntry = async (id) => {
    if (!window.confirm("Archive this record? It will leave the active logbook but remain in the audit history.")) return;
    try {
      await api(`/entries/${id}`, { method: "DELETE" });
      setNotice("Flight record deleted.");
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const createPilot = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await api("/admin/pilots", {
        method: "POST",
        body: JSON.stringify({ username: data.get("username"), password: data.get("password"), unit: data.get("unit") }),
      });
      event.currentTarget.reset();
      setNotice("Pilot account created.");
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const setPilotActive = async (pilot) => {
    const active = !pilot.is_active;
    if (!window.confirm(`${active ? "Reactivate" : "Disable"} ${pilot.username}'s account? ${active ? "" : "Their flight history will be preserved and sessions revoked."}`)) return;
    try {
      await api(`/admin/pilots/${pilot.id}/active?active=${active}`, { method: "PATCH" });
      setNotice(active ? "Pilot account reactivated." : "Pilot account disabled; records preserved.");
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const saveProfile = async (pilotId, profile) => {
    try {
      await api(`/admin/pilots/${pilotId}`, { method: "PUT", body: JSON.stringify(profile) });
      setNotice("Pilot profile updated.");
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const saveOwnProfile = async (profile) => {
    setBusy(true);
    try {
      const updated = await api("/account/profile", {
        method: "PUT",
        body: JSON.stringify(profile),
      });
      setUser(updated);
      setNotice("Profile saved.");
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = {
      registration_enabled: data.get("registration_enabled") === "on",
      approval_required: data.get("approval_required") === "on",
      currency_window_days: Number(data.get("currency_window_days")),
      min_total_hours: Number(data.get("min_total_hours")),
      min_night_hours: Number(data.get("min_night_hours")),
      min_instrument_hours: Number(data.get("min_instrument_hours")),
      min_landings: Number(data.get("min_landings")),
      backup_retention_days: Number(data.get("backup_retention_days")),
    };
    try {
      setSettings(await api("/admin/settings", { method: "PUT", body: JSON.stringify(payload) }));
      setNotice("Policies saved.");
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const review = async (entry, decision) => {
    const comment = window.prompt(
      decision === "approve" ? "Add an approval note (minimum 3 characters):" : "Explain what must be corrected (minimum 3 characters):",
    );
    if (!comment || comment.trim().length < 3) return;
    try {
      await api(`/admin/entries/${entry.id}/${decision === "approve" ? "approve" : "return"}`, {
        method: "POST", body: JSON.stringify({ comment: comment.trim() }),
      });
      setNotice(decision === "approve" ? "Flight approved and locked." : "Flight returned to the pilot for changes.");
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const makeBackup = async () => {
    try {
      const backup = await api("/admin/backups", { method: "POST" });
      setNotice(`Backup created: ${backup.name}`);
      await refresh();
    } catch (error) { setNotice(error.message); }
  };

  const downloadBackup = async (backup) => {
    try {
      const response = await fetch(`/api/admin/backups/${encodeURIComponent(backup.name)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Could not download backup");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = backup.name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) { setNotice(error.message); }
  };

  const restoreBackup = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !window.confirm(`Restore ${file.name}? This replaces the current database. A safety backup will be created first, and all users will need to sign in again.`)) return;
    try {
      const result = await api("/admin/backups/restore", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      setNotice(`Database restored. Safety backup: ${result.safety_backup}`);
      await signOut();
    } catch (error) { setNotice(error.message); }
  };

  const downloadCsv = (rows = entries) => {
    const columns = logColumns.map(([key]) => key);
    const csvValue = (value) => {
      const text = String(value ?? "");
      const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const csv = [columns.join(","), ...rows.map((entry) => columns.map((key) => csvValue(entry[key])).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "flight-hours.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!user) return <AuthScreen page={page} setPage={setPage} signIn={signIn} notice={notice} busy={busy} registrationEnabled={registrationEnabled} mfaRequired={mfaRequired} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Plane size={20} /></div><div><b>FLIGHT LOG</b><span>HOURS LEDGER</span></div></div>
        <div className="side-label">WORKSPACE</div>
        <button className={`side-link ${page === "ledger" || page === "entry" ? "active" : ""}`} onClick={() => setPage("ledger")}><BookOpen size={17} /> {user.is_admin ? "Full logbook" : "Flight log"}</button>
        {!user.is_admin && <button className={`side-link ${page === "profile" ? "active" : ""}`} onClick={() => setPage("profile")}><UserRound size={17} /> My profile</button>}
        {user.is_admin && <button className={`side-link ${page === "admin" || page === "pilot" ? "active" : ""}`} onClick={() => setPage("admin")}><ChartNoAxesCombined size={17} /> Admin dashboard</button>}
        <button className={`side-link ${page === "security" ? "active" : ""}`} onClick={() => setPage("security")}><ShieldCheck size={17} /> Account security</button>
        <div className="sidebar-bottom">
          <div className="local-note"><ShieldCheck size={16} /><span><b>Private & local</b><small>Data stays on this device</small></span></div>
          <div className="account"><div className="avatar">{(user.display_name || user.username)[0].toUpperCase()}</div><div className="account-copy"><b>{user.display_name || user.username}</b><small>{user.is_admin ? "Administrator" : "Pilot account"}</small></div><button className="icon-btn logout" onClick={signOut} title="Sign out"><LogOut size={17} /></button></div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar"><div><span className="eyebrow">{page === "pilot" ? "PILOT RECORDS" : page === "profile" ? "PILOT ACCOUNT" : user.is_admin ? "ADMINISTRATOR WORKSPACE" : "PERSONAL FLIGHT RECORDS"}</span><h1>{page === "admin" ? "Admin dashboard" : page === "pilot" ? selectedPilot?.username || "Pilot details" : page === "profile" ? "My profile" : page === "security" ? "Account security" : page === "entry" ? (editing ? "Edit flight record" : "New flight record") : user.is_admin ? "Full logbook" : "Flight log"}</h1></div><div className="top-actions">{(page === "ledger" || page === "pilot") && <button className="btn btn-quiet" onClick={() => downloadCsv(page === "pilot" ? pilotEntries : entries)}><ArrowDownToLine size={16} /> Export CSV</button>}{(page === "ledger" || page === "pilot") && <button className="btn btn-quiet" onClick={() => window.print()}><Printer size={16} /> Print / PDF</button>}{page === "ledger" && !user.is_admin && <button className="btn btn-dark" onClick={() => { setForm(emptyFlight(user.display_name || "")); setEditing(null); setEditingStatus(null); setReturnPage("ledger"); setNotice(""); setPage("entry"); }}><Plus size={17} /> Log a flight</button>}</div></header>
        {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
        {page === "entry" && <FlightForm form={form} setForm={setForm} saveEntry={saveEntry} cancel={() => { setPage(returnPage); setNotice(""); }} editing={editing} editingStatus={editingStatus} busy={busy} />}
        {page === "ledger" && (user.is_admin
          ? <AdvancedLogbook entries={entries} onPilot={(pilotId) => { setSelectedPilotId(pilotId); setPage("pilot"); }} openEdit={openEdit} removeEntry={removeEntry} onExport={downloadCsv} />
          : <Ledger entries={entries} totalHours={totalHours} isAdmin={false} openEdit={openEdit} removeEntry={removeEntry} currency={currency} submitEntry={async (entry) => {
            try {
              await api(`/entries/${entry.id}/submit`, { method: "POST" });
              setNotice("Flight record submitted for review.");
              await refresh();
            } catch (error) { setNotice(error.message); }
          }} />)}
        {page === "admin" && user.is_admin && <Admin
          summary={summary} entries={entries} createPilot={createPilot} setPilotActive={setPilotActive}
          openPilot={(pilotId) => { setSelectedPilotId(pilotId); setPage("pilot"); }}
          reviewQueue={reviewQueue} review={review} settings={settings} saveSettings={saveSettings}
          auditEvents={auditEvents} backups={backups} makeBackup={makeBackup}
          downloadBackup={downloadBackup} restoreBackup={restoreBackup}
        />}
        {page === "pilot" && user.is_admin && selectedPilot && <PilotDetail
          pilot={selectedPilot} entries={pilotEntries} openEdit={openEdit} removeEntry={removeEntry}
          back={() => setPage("admin")} saveProfile={saveProfile} settings={settings} api={api}
        />}
        {page === "security" && <SecurityPanel api={api} />}
        {page === "profile" && !user.is_admin && <PilotSelfProfile user={user} saveProfile={saveOwnProfile} busy={busy} />}
      </main>
    </div>
  );
}

function AuthScreen({ page, setPage, signIn, notice, busy, registrationEnabled, mfaRequired }) {
  const registering = page === "register" && registrationEnabled;
  return <div className="auth-page"><div className="auth-left"><div className="brand brand-light"><div className="brand-mark"><Plane size={20} /></div><div><b>FLIGHT LOG</b><span>HOURS LEDGER</span></div></div><div className="auth-story"><div className="hero-icon"><Plane size={24} /></div><span className="eyebrow">YOUR FLIGHT RECORD, REIMAGINED</span><h1>Every hour<br />counts.</h1><p>A clear, dependable record of every flight. Built for pilots, kept private on your device.</p><div className="hero-rule" /><div className="hero-tag"><BadgeCheck size={17} /> Secure pilot records · Local by design</div></div><div className="auth-footer">FLIGHT HOURS LEDGER <span>·</span> PRIVATE RECORD KEEPING</div></div><section className="auth-right"><div className="auth-card"><div className="mobile-brand"><Plane size={18} /> FLIGHT LOG</div><span className="eyebrow">{registering ? "CREATE YOUR ACCOUNT" : "WELCOME BACK"}</span><h2>{registering ? "Start your logbook" : "Sign in to your logbook"}</h2><p className="auth-intro">{registering ? "Create a pilot account to begin recording flights." : "Enter your credentials to access your flight records."}</p>{notice && <div className="error">{notice}</div>}<form onSubmit={(event) => signIn(event, registering ? "register" : "login")}><label>Username<input name="username" required minLength="3" maxLength="40" autoComplete="username" placeholder="Your username" /></label><label>Password<input name="password" type="password" required minLength={registering ? 12 : 1} maxLength="128" autoComplete={registering ? "new-password" : "current-password"} placeholder="Enter your password" /></label>{mfaRequired && <label>Authenticator code<input name="otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" placeholder="6-digit code" /></label>}{registering && <p className="password-hint">Use 12+ characters with uppercase, lowercase, a number, and a special character.</p>}<button className="btn btn-dark auth-submit" disabled={busy}>{busy ? "Please wait…" : registering ? "Create pilot account" : mfaRequired ? "Verify and sign in" : "Sign in"}<ArrowRight size={17} /></button></form>{registrationEnabled ? <div className="auth-switch">{registering ? "Already have an account?" : "New pilot?"} <button onClick={() => { setPage(registering ? "login" : "register"); }}>{registering ? "Sign in" : "Create an account"}</button></div> : <p className="password-hint">Pilot self-registration is disabled. Contact your administrator for account access.</p>}<div className="auth-local"><ShieldCheck size={17} /><span><b>Your log stays on this device</b><small>No cloud account or external data storage</small></span></div></div></section></div>;
}

function Stat({ icon: Icon, label, value, note }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={17} /></div></div><strong>{value}</strong><small>{note}</small></div>;
}

function Ledger({ entries, openEdit, removeEntry, currency, submitEntry }) {
  const approved = entries.filter((entry) => entry.status === "approved");
  const approvedHours = approved.reduce((sum, entry) => sum + entry.total_hours, 0);
  const yearEntries = approved.filter((entry) => entry.flight_date.slice(0, 4) === String(new Date().getFullYear()));
  const pendingCount = entries.filter((entry) => ["submitted", "correction_pending"].includes(entry.status)).length;
  const groupedHours = (key) => [...approved.reduce((groups, entry) => {
    const label = entry[key] || "Unspecified";
    groups.set(label, (groups.get(label) || 0) + entry.total_hours);
    return groups;
  }, new Map())].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const breakdowns = [
    ["By aircraft", groupedHours("aircraft_type")],
    ["By mission", groupedHours("mission")],
  ];
  const categories = [
    ["Single-engine", approved.reduce((sum, entry) => sum + entry.single_day + entry.single_night, 0)],
    ["Multi-engine", approved.reduce((sum, entry) => sum + entry.multi_day + entry.multi_night, 0)],
    ["Night", approved.reduce((sum, entry) => sum + entry.single_night + entry.multi_night, 0)],
    ["Instrument", approved.reduce((sum, entry) => sum + entry.instrument_simulated + entry.instrument_actual, 0)],
  ];
  return <>
    <section className="stats-grid">
      <Stat icon={Clock3} label="APPROVED FLIGHT HOURS" value={hours(approvedHours)} note="Approved records only" />
      <Stat icon={Plane} label="FLIGHTS LOGGED" value={entries.length} note={`${pendingCount} awaiting review`} />
      <Stat icon={ChartNoAxesCombined} label="THIS YEAR" value={hours(yearEntries.reduce((sum, entry) => sum + entry.total_hours, 0))} note={`${new Date().getFullYear()} approved hours`} />
    </section>
    {currency && <section className="panel currency-panel"><div className="currency-heading"><div><h2>Recent currency</h2><p>Approved activity in the last {currency.window_days} days · {prettyDate(currency.from_date)} – {prettyDate(currency.to_date)}</p></div><span className="count-pill">Configurable by your unit</span></div><div className="currency-checks">{currency.checks.map((check) => <div key={check.label} className={check.met ? "currency-ok" : "currency-low"}><span className="currency-dot" /><div><b>{check.label}</b><small>{check.configured ? `${check.actual} / ${check.minimum} required` : `${check.actual} · no minimum configured`}</small></div><strong>{check.configured ? check.met ? "Current" : "Below minimum" : "Not set"}</strong></div>)}</div></section>}
    <section className="category-summary pilot-category-summary">{categories.map(([label, value]) => <div key={label}><span>{label}</span><b>{hours(value)} <small>hr</small></b></div>)}</section>
    <section className="dashboard-breakdowns">{breakdowns.map(([title, values]) => <div className="panel breakdown-panel" key={title}><div className="panel-head"><div><h2>{title}</h2><p>Approved flight hours</p></div></div>{values.length ? <div className="breakdown-list">{values.map(([label, value]) => <div key={label}><span>{label}</span><div><i style={{ width: `${approvedHours ? value / approvedHours * 100 : 0}%` }} /></div><b>{hours(value)} hr</b></div>)}</div> : <p className="breakdown-empty">Approved flight records will appear here.</p>}</div>)}</section>
    <section className="panel ledger-panel"><div className="panel-head"><div><h2>My flight records</h2><p>Drafts and submitted flights remain outside approved totals until reviewed.</p></div><span className="count-pill">{entries.length} {entries.length === 1 ? "record" : "records"}</span></div>
      {entries.length === 0 ? <div className="empty"><div className="empty-icon"><Plane size={22} /></div><h3>No flights recorded yet</h3><p>Your flight entries will appear here once you log your first flight.</p></div> : <div className="table-wrap"><table><thead><tr><th>DATE</th><th>AIRCRAFT</th><th>PILOT / CO-PILOT</th><th>MISSION</th><th>HOURS</th><th>STATUS</th><th>REVIEW NOTE</th><th /></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td className="date-cell">{prettyDate(entry.flight_date)}</td><td><b>{entry.aircraft_type}</b><small className="sub-cell">{entry.aircraft_number || "—"}</small></td><td>{entry.pilot_name}<small className="sub-cell">{entry.co_pilot ? `Co: ${entry.co_pilot}` : "No co-pilot"}</small></td><td>{entry.mission || "—"}</td><td><span className="hours-tag">{hours(entry.total_hours)} hr</span></td><td><span className={`status-pill status-${entry.status}`}>{entry.status.replaceAll("_", " ")}</span></td><td className="review-note">{entry.review_comment || "—"}</td><td className="row-actions">{["draft", "needs_changes", "approved"].includes(entry.status) && <button title="Edit record" onClick={() => openEdit(entry)}><span className="sr-only">Edit</span>✎</button>}{["draft", "needs_changes"].includes(entry.status) && <button className="submit-entry" onClick={() => submitEntry(entry)} title="Submit for admin review">Submit</button>}<button title="Archive record" onClick={() => removeEntry(entry.id)}><span className="sr-only">Archive</span><Trash2 size={15} /></button></td></tr>)}</tbody></table></div>}
    </section>
  </>;
}

function AdvancedLogbook({ entries, onPilot, openEdit, removeEntry, onExport, showPilotColumn = true }) {
  const [search, setSearch] = useState("");
  const [pilotFilter, setPilotFilter] = useState("");
  const [unitFilter, setUnitFilter] = useState("");
  const [aircraftFilter, setAircraftFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState({ key: "flight_date", direction: "desc" });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);

  const pilots = useMemo(
    () => [...new Map(entries.map((entry) => [entry.user_id, { id: entry.user_id, username: entry.username, unit: entry.unit }])).values()]
      .sort((a, b) => a.username.localeCompare(b.username)),
    [entries],
  );
  const aircraftTypes = useMemo(
    () => [...new Set(entries.map((entry) => entry.aircraft_type).filter(Boolean))].sort(),
    [entries],
  );
  const units = useMemo(
    () => [...new Set(entries.map((entry) => entry.unit).filter(Boolean))].sort(),
    [entries],
  );
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (pilotFilter && String(entry.user_id) !== pilotFilter) return false;
      if (unitFilter && entry.unit !== unitFilter) return false;
      if (aircraftFilter && entry.aircraft_type !== aircraftFilter) return false;
      if (statusFilter && entry.status !== statusFilter) return false;
      if (fromDate && entry.flight_date < fromDate) return false;
      if (toDate && entry.flight_date > toDate) return false;
      return !needle || Object.values(entry).some((value) => String(value ?? "").toLowerCase().includes(needle));
    }).sort((a, b) => {
      const left = a[sort.key] ?? "";
      const right = b[sort.key] ?? "";
      const comparison = typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
      return sort.direction === "asc" ? comparison : -comparison;
    });
  }, [entries, search, pilotFilter, unitFilter, aircraftFilter, statusFilter, fromDate, toDate, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const filteredHours = filtered.reduce((sum, entry) => sum + entry.total_hours, 0);
  const columns = showPilotColumn ? logColumns : logColumns.filter(([key]) => key !== "username");
  const totalColumnIndex = columns.findIndex(([key]) => key === "total_hours");

  const updateSort = (key) => {
    setSort((current) => current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
      : { key, direction: key === "flight_date" ? "desc" : "asc" });
    setPage(1);
  };
  const clearFilters = () => {
    setSearch("");
    setPilotFilter("");
    setUnitFilter("");
    setAircraftFilter("");
    setStatusFilter("");
    setFromDate("");
    setToDate("");
    setPage(1);
  };
  const hasFilters = search || pilotFilter || unitFilter || aircraftFilter || statusFilter || fromDate || toDate;

  return <section className="panel full-logbook">
    <div className="panel-head"><div><h2>Complete flight logbook</h2><p>All recorded fields, sortable columns, and filters across every pilot.</p></div><span className="count-pill">{filtered.length} / {entries.length} records</span></div>
    <div className="logbook-filters">
      <label className="search-control"><Search size={16} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search pilot, aircraft, mission..." /></label>
      <label>Pilot<select value={pilotFilter} onChange={(event) => { setPilotFilter(event.target.value); setPage(1); }}><option value="">All pilots</option>{pilots.map((pilot) => <option key={pilot.id} value={pilot.id}>{pilot.username}</option>)}</select></label>
      <label>Unit<select value={unitFilter} onChange={(event) => { setUnitFilter(event.target.value); setPage(1); }}><option value="">All units</option>{units.map((unit) => <option key={unit}>{unit}</option>)}</select></label>
      <label>Aircraft type<select value={aircraftFilter} onChange={(event) => { setAircraftFilter(event.target.value); setPage(1); }}><option value="">All aircraft</option>{aircraftTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
      <label>Review status<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="">All statuses</option>{["draft", "submitted", "correction_pending", "needs_changes", "approved"].map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></label>
      <label>From<input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(1); }} /></label>
      <label>To<input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(1); }} /></label>
      <button className="btn btn-quiet filter-reset" onClick={clearFilters} disabled={!hasFilters}>Clear</button>
      <button className="btn btn-quiet filter-export" onClick={() => onExport(filtered)}><ArrowDownToLine size={15} /> Export filtered</button>
    </div>
    <div className="filtered-summary"><span><b>{filtered.length}</b> matching flights</span><span>Filtered total: <b>{hours(filteredHours)} hr</b></span></div>
    {filtered.length === 0 ? <div className="empty"><div className="empty-icon"><Search size={20} /></div><h3>No matching flights</h3><p>Try changing or clearing the filters.</p></div> : <div className="table-wrap advanced-table-wrap"><table className="advanced-table"><thead><tr>{columns.map(([key, label]) => <th key={key}><button className="sortable-header" onClick={() => updateSort(key)}>{label}{sort.key === key ? (sort.direction === "asc" ? <ChevronUp size={13} /> : <ChevronDown size={13} />) : <ArrowUpDown size={12} />}</button></th>)}<th>Actions</th></tr></thead><tbody>        {visible.map((entry) => <tr key={entry.id}>{columns.map(([key, , type]) => <td key={key}>{key === "flight_date" ? prettyDate(entry[key]) : key.endsWith("_at") ? entry[key] ? new Date(entry[key]).toLocaleString() : "—" : key === "username" ? <button className="pilot-link" onClick={() => onPilot?.(entry.user_id)}><span>{entry.username?.[0]?.toUpperCase() || "?"}</span>{entry.username || "—"}</button> : type === "number" && !["landings_day", "landings_night", "instrument_approaches", "reviewed_by"].includes(key) ? hours(entry[key]) : entry[key] || "—"}</td>)}<td className="row-actions"><button title="Edit flight record" onClick={() => openEdit(entry)}><span className="sr-only">Edit</span>✎</button><button title="Delete flight record" onClick={() => removeEntry(entry.id)}><span className="sr-only">Delete</span><Trash2 size={15} /></button></td></tr>)}</tbody><tfoot><tr className="totals-row"><td colSpan={totalColumnIndex}>FILTERED TOTALS</td>{columns.slice(totalColumnIndex).map(([key, , type]) => <td key={key}>{type === "number" ? key === "total_hours" || fields.some(([field]) => field === key) ? hours(filtered.reduce((sum, entry) => sum + (entry[key] || 0), 0)) : ["landings_day", "landings_night", "instrument_approaches"].includes(key) ? filtered.reduce((sum, entry) => sum + (entry[key] || 0), 0) : "" : ""}</td>)}<td /></tr></tfoot></table></div>}
    <div className="table-pagination"><label>Rows per page<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label><span>{filtered.length === 0 ? "0" : (currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length}</span><div><button className="icon-btn" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={currentPage === 1} aria-label="Previous page"><ChevronLeft size={17} /></button><span className="page-number">{currentPage} / {pageCount}</span><button className="icon-btn" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={currentPage === pageCount} aria-label="Next page"><ChevronRight size={17} /></button></div></div>
  </section>;
}

function PilotDetail({ pilot, entries, openEdit, removeEntry, back, saveProfile, settings, api }) {
  const [revisions, setRevisions] = useState([]);
  useEffect(() => {
    api(`/admin/pilots/${pilot.id}/revisions`).then(setRevisions).catch(() => setRevisions([]));
  }, [pilot.id]);
  const approved = entries.filter((entry) => entry.status === "approved");
  const total = approved.reduce((sum, entry) => sum + entry.total_hours, 0);
  const thisYear = approved.filter((entry) => entry.flight_date.slice(0, 4) === String(new Date().getFullYear()));
  const thisMonth = thisYear.filter((entry) => Number(entry.flight_date.slice(5, 7)) === new Date().getMonth() + 1);
  const windowDays = settings?.currency_window_days || 90;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - windowDays);
  const recent = approved.filter((entry) => entry.flight_date >= cutoff.toISOString().slice(0, 10));
  const currencyTotals = {
    total: recent.reduce((sum, entry) => sum + entry.total_hours, 0),
    night: recent.reduce((sum, entry) => sum + entry.single_night + entry.multi_night, 0),
    instrument: recent.reduce((sum, entry) => sum + entry.instrument_simulated + entry.instrument_actual, 0),
    landings: recent.reduce((sum, entry) => sum + entry.landings_day + entry.landings_night, 0),
  };
  const currencyChecks = [
    ["Flight hours", currencyTotals.total, settings?.min_total_hours || 0],
    ["Night hours", currencyTotals.night, settings?.min_night_hours || 0],
    ["Instrument hours", currencyTotals.instrument, settings?.min_instrument_hours || 0],
    ["Landings", currencyTotals.landings, settings?.min_landings || 0],
  ];
  const categoryHours = [
    ["SINGLE ENGINE", approved.reduce((sum, entry) => sum + entry.single_day + entry.single_night, 0)],
    ["MULTI ENGINE", approved.reduce((sum, entry) => sum + entry.multi_day + entry.multi_night, 0)],
    ["DECK LANDINGS", approved.reduce((sum, entry) => sum + entry.deck_landing_day + entry.deck_landing_night, 0)],
    ["INSTRUMENT", approved.reduce((sum, entry) => sum + entry.instrument_simulated + entry.instrument_actual, 0)],
  ];
  return <div className="pilot-detail">
    <button className="back-link" onClick={back}><ArrowLeft size={16} /> Back to admin dashboard</button>
    <div className="pilot-profile"><div className="profile-avatar">{(pilot.display_name || pilot.username)[0].toUpperCase()}</div><div><span className="eyebrow">PILOT LOGBOOK · {pilot.is_active ? "ACTIVE" : "DISABLED"}</span><h2>{pilot.display_name || pilot.username}</h2><p>Username: {pilot.username}{pilot.rank ? ` · ${pilot.rank}` : ""}{pilot.posting ? ` · ${pilot.posting}` : ""}</p>{pilot.personnel_id && <p>Personnel ID: {pilot.personnel_id}</p>}<p>{pilot.unit || "No unit assigned"} · Account created {prettyDate(pilot.created_at.slice(0, 10))} · {entries.length} flight records ({approved.length} approved)</p>{pilot.qualifications && <p>Qualifications: {pilot.qualifications}</p>}</div></div>
    <section className="stats-grid pilot-stats"><Stat icon={Clock3} label="APPROVED FLIGHT HOURS" value={hours(total)} note="Approved records only" /><Stat icon={Plane} label="FLIGHTS LOGGED" value={entries.length} note={`${entries.length - approved.length} not approved`} /><Stat icon={ChartNoAxesCombined} label="THIS YEAR" value={hours(thisYear.reduce((sum, entry) => sum + entry.total_hours, 0))} note={`${thisYear.length} approved flights in ${new Date().getFullYear()}`} /><Stat icon={Clock3} label="THIS MONTH" value={hours(thisMonth.reduce((sum, entry) => sum + entry.total_hours, 0))} note={`${thisMonth.length} approved flights this month`} /></section>
    <section className="category-summary">{categoryHours.map(([label, value]) => <div key={label}><span>{label}</span><b>{hours(value)} <small>hr</small></b></div>)}</section>
    <section className="panel currency-panel"><div className="currency-heading"><div><h2>Recent currency · {windowDays} days</h2><p>Uses approved records only. Standards are configured in admin policies.</p></div></div><div className="currency-checks">{currencyChecks.map(([label, actual, minimum]) => <div key={label} className={minimum === 0 || actual >= minimum ? "currency-ok" : "currency-low"}><span className="currency-dot" /><div><b>{label}</b><small>{minimum ? `${actual} / ${minimum} required` : `${actual} · no minimum configured`}</small></div><strong>{minimum ? actual >= minimum ? "Current" : "Below minimum" : "Not set"}</strong></div>)}</div></section>
    <PilotProfileForm pilot={pilot} saveProfile={saveProfile} />
    <details className="panel revision-panel"><summary>Record revision history ({revisions.length})</summary><div className="table-wrap"><table><thead><tr><th>WHEN</th><th>ACTOR</th><th>ACTION</th><th>FLIGHT</th><th>SNAPSHOT</th></tr></thead><tbody>{revisions.map((revision) => <tr key={revision.id}><td>{new Date(revision.created_at).toLocaleString()}</td><td>{revision.actor_username}</td><td>{revision.action.replaceAll("_", " ")}</td><td>{prettyDate(revision.flight_date)} · {revision.aircraft_type}</td><td className="audit-details">{JSON.stringify(revision.snapshot)}</td></tr>)}{revisions.length === 0 && <tr><td colSpan="5">No revisions recorded.</td></tr>}</tbody></table></div></details>
    <AdvancedLogbook entries={entries} openEdit={openEdit} removeEntry={removeEntry} showPilotColumn={false} onExport={(rows) => {
      const csvRows = rows.map((entry) => ({ ...entry, username: pilot.username }));
      const csv = [logColumns.map(([key]) => key).join(","), ...csvRows.map((entry) => logColumns.map(([key]) => {
        const text = String(entry[key] ?? "");
        const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safe.replaceAll('"', '""')}"`;
      }).join(","))].join("\n");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      link.download = `${pilot.username}-flight-hours.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    }} />
  </div>;
}

function FlightForm({ form, setForm, saveEntry, cancel, editing, editingStatus, busy }) {
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const countFields = ["landings_day", "landings_night", "instrument_approaches"];
  const input = (key, label, type = "text", required = false) => {
    const isHours = key === "total_hours" || fields.some(([field]) => field === key);
    return <label key={key}>{label}<input type={type} required={required} value={form[key] ?? ""} onChange={(event) => update(key, type === "number" ? Number(event.target.value) : event.target.value)} min={type === "number" ? 0 : undefined} max={type === "number" ? key === "total_hours" ? 24 : isHours ? form.total_hours : 100 : undefined} step={type === "number" ? isHours ? "0.1" : "1" : undefined} /></label>;
  };
  return <form className="panel flight-form" onSubmit={saveEntry}>
    {editingStatus === "needs_changes" && <div className="review-feedback"><b>Returned for correction:</b> {form.review_comment || "Review the record and submit it again."}</div>}
    <div className="form-section"><div className="section-title"><span>01</span><div><h2>Flight details</h2><p>Enter date, aircraft, mission, and crew information.</p></div></div><div className="form-grid">{input("flight_date", "Date", "date", true)}{input("aircraft_type", "Aircraft type", "text", true)}{input("aircraft_number", "Aircraft number")}{input("mission", "Mission")}{input("pilot_name", "Pilot", "text", true)}{input("co_pilot", "Co-pilot")}</div></div>
    <div className="form-section"><div className="section-title"><span>02</span><div><h2>Flight time</h2><p>Record duration in decimal hours (e.g. 1.5).</p></div></div><div className="form-grid total-field">{input("total_hours", "Total flight hours", "number", true)}</div><div className="subheading">HOUR CATEGORIES <span>OPTIONAL</span></div><div className="form-grid category-grid">{fields.map(([key, label]) => input(key, label, "number"))}</div><div className="subheading">LANDINGS & INSTRUMENT APPROACHES</div><div className="form-grid">{input("landings_day", "Day landings", "number")}{input("landings_night", "Night landings", "number")}{input("instrument_approaches", "Instrument approaches", "number")}</div></div>
    <div className="form-footer"><span>Approved entries are locked. Corrections require a reason and admin review.</span><div><button type="button" className="btn btn-quiet" onClick={cancel}>Cancel</button>{editingStatus === "approved" ? <button className="btn btn-dark" value="submit" disabled={busy}>{busy ? "Submitting…" : "Submit correction request"}</button> : <><button className="btn btn-quiet" value="draft" disabled={busy}>Save draft</button><button className="btn btn-dark" value="submit" disabled={busy}>{busy ? "Submitting…" : editing ? "Save & submit" : "Save & submit for review"}</button></>}</div></div>
  </form>;
}

function Admin({ summary, entries, createPilot, setPilotActive, openPilot, reviewQueue, review, settings, saveSettings, auditEvents, backups, makeBackup, downloadBackup, restoreBackup }) {
  const [tab, setTab] = useState("overview");
  if (!summary || !settings) return <div className="panel loading">Loading administrator workspace…</div>;
  const tabs = [
    ["overview", "Roster & overview"],
    ["review", `Review queue${reviewQueue.length ? ` · ${reviewQueue.length}` : ""}`],
    ["policies", "Policies & currency"],
    ["audit", "Audit history"],
    ["backups", "Backups & restore"],
  ];
  return <div className="admin-content">
    <nav className="admin-tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? "selected" : ""} onClick={() => setTab(key)}>{label}</button>)}</nav>
    {tab === "overview" && <>
      <section className="stats-grid">
        <Stat icon={UserRound} label="ACTIVE PILOTS" value={summary.pilot_count} note="Enabled pilot accounts" />
        <Stat icon={BookOpen} label="FLIGHT RECORDS" value={summary.entry_count} note={`${summary.pending_count} awaiting review`} />
        <Stat icon={Clock3} label="APPROVED HOURS" value={hours(summary.total_hours)} note="Approved records only" />
        <Stat icon={ChartNoAxesCombined} label="THIS MONTH" value={hours(summary.month_hours)} note={new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" })} />
      </section>
      <section className="panel admin-panel">
        <div className="panel-head"><div><h2>Pilot accounts</h2><p>Open a pilot logbook, update their unit profile, or disable access without deleting history.</p></div><span className="count-pill">{summary.pilots.length} accounts</span></div>
        <form className="create-pilot" onSubmit={createPilot}>
          <div><label>Username<input name="username" required minLength="3" maxLength="40" placeholder="Pilot username" /></label></div>
          <div><label>Temporary password<input name="password" type="password" required minLength="12" placeholder="12+ chars, upper/lower/number/symbol" /></label></div>
          <div><label>Unit<input name="unit" maxLength="100" placeholder="Optional unit" /></label></div>
          <button className="btn btn-dark"><Plus size={16} /> Add pilot</button>
          <small>Self-registration is controlled by the policy below.</small>
        </form>
        <div className="table-wrap"><table><thead><tr><th>USERNAME</th><th>UNIT</th><th>ACCOUNT</th><th>RECORDS</th><th>APPROVED HOURS</th><th>LOGBOOK</th><th>ACCESS</th></tr></thead><tbody>
          {summary.pilots.map((pilot) => {
            const pilotEntries = entries.filter((entry) => entry.user_id === pilot.id);
            const approved = pilotEntries.filter((entry) => entry.status === "approved");
            return <tr key={pilot.id}>
              <td><span className="pilot-tag"><span>{pilot.username[0].toUpperCase()}</span>{pilot.username}</span></td>
              <td>{pilot.unit || "—"}</td><td><span className={`status-pill ${pilot.is_active ? "status-approved" : "status-archived"}`}>{pilot.is_active ? "active" : "disabled"}</span></td>
              <td>{pilotEntries.length}</td><td>{hours(approved.reduce((sum, item) => sum + item.total_hours, 0))} hr</td>
              <td><button className="btn btn-quiet pilot-view" onClick={() => openPilot(pilot.id)}><Eye size={14} /> View details</button></td>
              <td><button className="btn btn-quiet pilot-view" onClick={() => setPilotActive(pilot)}>{pilot.is_active ? "Disable" : "Reactivate"}</button></td>
            </tr>;
          })}
          {summary.pilots.length === 0 && <tr><td colSpan="7" className="no-pilots">No pilot accounts have registered yet.</td></tr>}
        </tbody></table></div>
      </section>
      <div className="admin-footnote"><ShieldCheck size={16} /> Passwords are never displayed. Disabling an account revokes its sessions and preserves its records.</div>
    </>}
    {tab === "review" && <ReviewQueue entries={reviewQueue} review={review} />}
    {tab === "policies" && <PolicyPanel settings={settings} saveSettings={saveSettings} />}
    {tab === "audit" && <AuditPanel events={auditEvents} />}
    {tab === "backups" && <BackupPanel backups={backups} makeBackup={makeBackup} downloadBackup={downloadBackup} restoreBackup={restoreBackup} />}
  </div>;
}

function ReviewQueue({ entries, review }) {
  return <section className="panel admin-panel"><div className="panel-head"><div><h2>Flight review queue</h2><p>Approve and lock a submitted record, or return it to the pilot with correction instructions.</p></div><span className="count-pill">{entries.length} awaiting review</span></div>{entries.length === 0 ? <div className="empty"><div className="empty-icon"><ShieldCheck size={20} /></div><h3>Queue is clear</h3><p>New pilot submissions will appear here.</p></div> : <div className="review-list">{entries.map((entry) => <article className="review-card" key={entry.id}><div className="review-card-head"><div><b>{entry.username}</b><span>{prettyDate(entry.flight_date)} · {entry.aircraft_type} {entry.aircraft_number}</span></div><span className={`status-pill status-${entry.status}`}>{entry.status.replaceAll("_", " ")}</span></div><div className="review-details"><span><small>PILOT</small>{entry.pilot_name}</span><span><small>CO-PILOT</small>{entry.co_pilot || "—"}</span><span><small>MISSION</small>{entry.mission || "—"}</span><span><small>TOTAL TIME</small>{hours(entry.total_hours)} hr</span><span><small>LANDINGS D/N</small>{entry.landings_day} / {entry.landings_night}</span><span><small>INSTRUMENT APPROACHES</small>{entry.instrument_approaches}</span></div>{entry.review_comment && <p className="review-feedback"><b>Pilot correction note:</b> {entry.review_comment}</p>}<div className="review-actions"><button className="btn btn-quiet" onClick={() => review(entry, "return")}>Return for correction</button><button className="btn btn-dark" onClick={() => review(entry, "approve")}>Approve & lock</button></div></article>)}</div>}</section>;
}

function PolicyPanel({ settings, saveSettings }) {
  return <section className="panel policy-panel"><div className="panel-head"><div><h2>Unit policies</h2><p>Currency checks are advisory only. Zero minimum disables that check; set the actual policy approved by your unit.</p></div></div><form onSubmit={saveSettings}>
    <div className="policy-toggles"><label><input type="checkbox" name="registration_enabled" defaultChecked={settings.registration_enabled} /> Allow pilot self-registration</label><label><input type="checkbox" name="approval_required" defaultChecked={settings.approval_required} /> Require admin approval before hours count as approved</label></div>
    <div className="policy-grid"><label>Currency window (days)<input name="currency_window_days" type="number" min="1" max="3650" defaultValue={settings.currency_window_days} /></label><label>Minimum total hours<input name="min_total_hours" type="number" min="0" step="0.1" defaultValue={settings.min_total_hours} /></label><label>Minimum night hours<input name="min_night_hours" type="number" min="0" step="0.1" defaultValue={settings.min_night_hours} /></label><label>Minimum instrument hours<input name="min_instrument_hours" type="number" min="0" step="0.1" defaultValue={settings.min_instrument_hours} /></label><label>Minimum day/night landings<input name="min_landings" type="number" min="0" step="1" defaultValue={settings.min_landings} /></label><label>Backup retention days<input name="backup_retention_days" type="number" min="0" max="3650" step="1" defaultValue={settings.backup_retention_days} /><small>0 keeps all local backups. Cleanup runs only when a positive period is configured.</small></label></div>
    <p className="policy-warning">These configurable thresholds are not regulatory compliance determinations. Confirm unit-approved criteria before relying on them.</p><button className="btn btn-dark">Save policies</button>
  </form></section>;
}

function AuditPanel({ events }) {
  return <section className="panel admin-panel"><div className="panel-head"><div><h2>Audit history</h2><p>Recent account, record, review, and configuration actions.</p></div><span className="count-pill">Latest {events.length}</span></div><div className="table-wrap"><table><thead><tr><th>WHEN</th><th>ACTOR</th><th>ACTION</th><th>RECORD</th><th>DETAILS</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{new Date(event.created_at).toLocaleString()}</td><td>{event.actor}</td><td>{event.action.replaceAll("_", " ")}</td><td>{event.entity_type}{event.entity_id ? ` #${event.entity_id}` : ""}</td><td className="audit-details">{JSON.stringify(event.details)}</td></tr>)}{events.length === 0 && <tr><td colSpan="5" className="no-pilots">No audit events recorded yet.</td></tr>}</tbody></table></div></section>;
}

function BackupPanel({ backups, makeBackup, downloadBackup, restoreBackup }) {
  return <section className="panel admin-panel"><div className="panel-head"><div><h2>Local backups</h2><p>Daily automatic and on-demand SQLite backups stay on this computer.</p></div><button className="btn btn-dark" onClick={makeBackup}><Plus size={15} /> Create backup now</button></div><div className="backup-warning"><ShieldCheck size={16} /> Backups contain sensitive flight records. Store and transfer them only using approved protected storage.</div><div className="backup-restore"><label className="btn btn-quiet">Restore from backup file<input type="file" accept=".sqlite3,.db" onChange={restoreBackup} hidden /></label><span>A verified safety backup is created before restore. All existing sessions are revoked.</span></div><div className="table-wrap"><table><thead><tr><th>BACKUP</th><th>CREATED</th><th>SIZE</th><th /></tr></thead><tbody>{backups.map((backup) => <tr key={backup.name}><td>{backup.name}</td><td>{new Date(backup.created_at).toLocaleString()}</td><td>{(backup.size_bytes / 1024).toFixed(1)} KB</td><td><button className="btn btn-quiet pilot-view" onClick={() => downloadBackup(backup)}><ArrowDownToLine size={14} /> Download</button></td></tr>)}{backups.length === 0 && <tr><td colSpan="4" className="no-pilots">No backups yet.</td></tr>}</tbody></table></div></section>;
}

function PilotSelfProfile({ user, saveProfile, busy }) {
  const [values, setValues] = useState({
    display_name: user.display_name || "",
    personnel_id: user.personnel_id || "",
    rank: user.rank || "",
    posting: user.posting || "",
  });
  const submit = (event) => {
    event.preventDefault();
    saveProfile(values);
  };
  const update = (key) => (event) => {
    setValues((current) => ({ ...current, [key]: event.target.value }));
  };
  return <section className="panel self-profile">
    <div className="panel-head"><div><h2>Personal and service details</h2><p>Update how your name and service details appear in your account.</p></div></div>
    <form onSubmit={submit}>
      <div className="self-profile-grid">
        <label>Display name<input value={values.display_name} onChange={update("display_name")} maxLength="100" autoComplete="name" placeholder="Name shown in your account" /></label>
        <label>Service / personnel ID <span className="optional-label">OPTIONAL</span><input value={values.personnel_id} onChange={update("personnel_id")} maxLength="80" autoComplete="off" spellCheck="false" placeholder="Enter only if needed" /></label>
        <label>Rank<input value={values.rank} onChange={update("rank")} maxLength="80" autoComplete="organization-title" placeholder="Rank (optional)" /></label>
        <label>Posting / station<input value={values.posting} onChange={update("posting")} maxLength="150" placeholder="Posting or station (optional)" /></label>
      </div>
      <section className="verified-profile">
        <div><small>ASSIGNED UNIT</small><b>{user.unit || "Not assigned"}</b></div>
        <div><small>QUALIFICATIONS / ENDORSEMENTS</small><b>{user.qualifications || "Not recorded"}</b></div>
        <span>Unit and qualifications are managed by an administrator.</span>
      </section>
      <p className="profile-privacy-note">Service ID is visible to administrators with roster access. This local app does not encrypt profile data; avoid entering classified or otherwise restricted information.</p>
      <button className="btn btn-dark" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  </section>;
}

function PilotProfileForm({ pilot, saveProfile }) {
  const submit = (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    saveProfile(pilot.id, { unit: data.get("unit"), qualifications: data.get("qualifications") });
  };
  return <details className="panel profile-editor"><summary>Edit unit and qualification profile</summary><form onSubmit={submit}><label>Unit<input name="unit" maxLength="100" defaultValue={pilot.unit} /></label><label>Qualifications / endorsements<textarea name="qualifications" maxLength="4000" rows="3" defaultValue={pilot.qualifications} placeholder="Only enter organization-approved information" /></label><button className="btn btn-dark">Save profile</button></form></details>;
}

function SecurityPanel({ api }) {
  const [enabled, setEnabled] = useState(false);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => { api("/auth/mfa/status").then((result) => setEnabled(result.enabled)).catch((error) => setNotice(error.message)); }, []);
  const startSetup = async () => {
    try { const result = await api("/auth/mfa/setup", { method: "POST" }); setSecret(result.secret); setNotice("Add the secret to an authenticator app, then verify a current 6-digit code."); }
    catch (error) { setNotice(error.message); }
  };
  const enable = async (event) => {
    event.preventDefault();
    try { await api("/auth/mfa/enable", { method: "POST", body: JSON.stringify({ code }) }); setEnabled(true); setSecret(""); setCode(""); setNotice("Multi-factor authentication enabled."); }
    catch (error) { setNotice(error.message); }
  };
  const disable = async (event) => {
    event.preventDefault();
    try { await api("/auth/mfa/disable", { method: "POST", body: JSON.stringify({ password, code }) }); setEnabled(false); setPassword(""); setCode(""); setNotice("Multi-factor authentication disabled."); }
    catch (error) { setNotice(error.message); }
  };
  return <section className="panel security-panel"><div className="panel-head"><div><h2>Authenticator sign-in</h2><p>Use a time-based one-time password from an authenticator app.</p></div><span className={`status-pill ${enabled ? "status-approved" : "status-draft"}`}>{enabled ? "enabled" : "not enabled"}</span></div>{notice && <p className="security-notice">{notice}</p>}{enabled ? <form onSubmit={disable} className="security-form"><label>Current password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label><label>Authenticator code<input inputMode="numeric" pattern="[0-9]{6}" maxLength="6" value={code} onChange={(event) => setCode(event.target.value)} required /></label><button className="btn btn-quiet">Disable MFA</button></form> : <>{secret ? <form onSubmit={enable} className="security-form"><label>Secret key for authenticator<input readOnly value={secret} onFocus={(event) => event.target.select()} /></label><label>6-digit verification code<input inputMode="numeric" pattern="[0-9]{6}" maxLength="6" value={code} onChange={(event) => setCode(event.target.value)} required /></label><button className="btn btn-dark">Verify & enable</button></form> : <button className="btn btn-dark" onClick={startSetup}>Set up authenticator MFA</button>}</>}</section>;
}

export default App;
