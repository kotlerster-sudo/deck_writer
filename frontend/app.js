const { useState, useEffect, useRef, useCallback } = React;

const API = "";

async function apiFetch(path, opts = {}) {
  const token = localStorage.getItem("reviewer_token");
  const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(API + path, { ...opts, headers });
  if (res.status === 401) {
    localStorage.removeItem("reviewer_token");
    window.dispatchEvent(new Event("auth-expired"));
  }
  return res;
}

// ── Spinner ───────────────────────────────────────────────────────────────────
function Spinner() {
  return (
    <span className="spinner" aria-label="Loading">
      <span />
      <span />
      <span />
    </span>
  );
}

// ── Doc count banner ──────────────────────────────────────────────────────────
function DocCountBanner({ count, lastUpdated }) {
  const formatted = lastUpdated
    ? new Date(lastUpdated).toLocaleString(undefined, {
        month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
      })
    : null;
  return (
    <div className="doc-banner">
      <span>Drawing from <strong>{count}</strong> reference {count === 1 ? "document" : "documents"}</span>
      {formatted && <span className="last-updated">Last updated {formatted}</span>}
    </div>
  );
}

// ── Draft generation view ─────────────────────────────────────────────────────
function DraftView({ token, onNeedLogin }) {
  const [form, setForm] = useState({
    org_name: "",
    sector: "Health",
    grant_amount_value: "",
    grant_amount_currency: "USD",
    org_description: "",
    concerns: "",
    recommendation: "Approve",
  });
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [docCount, setDocCount] = useState(0);
  const [lastUpdated, setLastUpdated] = useState("");
  const outputRef = useRef(null);

  useEffect(() => {
    fetch(API + "/doc-count")
      .then((r) => r.json())
      .then((d) => {
        setDocCount(d.count ?? 0);
        setLastUpdated(d.last_updated ?? "");
      })
      .catch(() => {});
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!form.org_name.trim() || !form.org_description.trim() || !form.concerns.trim()) {
      setError("Organisation name, description, and concerns are required.");
      return;
    }
    setError("");
    setLoading(true);
    setDraft("");
    setSaveStatus("");
    try {
      const res = await apiFetch("/generate", {
        method: "POST",
        body: JSON.stringify({
          org_name: form.org_name,
          sector: form.sector,
          grant_amount: `${form.grant_amount_currency} ${form.grant_amount_value}`.trim(),
          org_description: form.org_description,
          concerns: form.concerns,
          recommendation: form.recommendation,
        }),
      });
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const data = await res.json();
      setDraft(data.draft);
      setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    } catch (err) {
      setError(err.message || "Generation failed. Check your API key and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const el = document.createElement("textarea");
      el.value = draft;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSaveReference = async () => {
    if (!token) { onNeedLogin(); return; }
    setSaving(true);
    setSaveStatus("");
    try {
      const res = await apiFetch("/save-reference", {
        method: "POST",
        body: JSON.stringify({ content: draft }),
      });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      setSaveStatus(`Saved as ${data.filename}`);
      const updated = await fetch(API + "/doc-count").then((r) => r.json());
      setDocCount(updated.count ?? docCount);
      setLastUpdated(updated.last_updated ?? lastUpdated);
    } catch (err) {
      setSaveStatus("Save failed. Are you still logged in?");
    } finally {
      setSaving(false);
    }
  };

  const sectors = ["Health", "Education", "Livelihoods", "Environment", "Rights", "Other"];
  const currencies = ["USD", "INR", "EUR", "GBP", "SGD", "AUD"];
  const recommendations = ["Approve", "Conditional Approval", "Decline"];
  const concernsLen = form.concerns.length;

  return (
    <div className="view draft-view">
      <header className="app-header">
        <div>
          <h1>Funding Approval Notes</h1>
          <p className="subtitle">Internal grant assessment drafting tool</p>
        </div>
        <div className="header-right">
          {token ? (
            <span className="badge badge-reviewer">Reviewer</span>
          ) : (
            <button className="btn-link" onClick={onNeedLogin}>Admin login</button>
          )}
          <a className="btn-link" href="/admin">Admin</a>
        </div>
      </header>

      <DocCountBanner count={docCount} lastUpdated={lastUpdated} />

      <main className="main-content">
        <form className="draft-form" onSubmit={handleGenerate}>
          <div className="form-row two-col">
            <div className="field">
              <label htmlFor="org_name">Organisation name</label>
              <input
                id="org_name"
                type="text"
                value={form.org_name}
                onChange={set("org_name")}
                placeholder="e.g. Praja Foundation"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sector">Sector</label>
              <select id="sector" value={form.sector} onChange={set("sector")}>
                {sectors.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="grant_amount">Grant amount requested</label>
            <div className="amount-row">
              <select
                className="currency-select"
                value={form.grant_amount_currency}
                onChange={set("grant_amount_currency")}
              >
                {currencies.map((c) => <option key={c}>{c}</option>)}
              </select>
              <input
                id="grant_amount"
                type="text"
                inputMode="numeric"
                value={form.grant_amount_value}
                onChange={set("grant_amount_value")}
                placeholder="e.g. 2,500,000"
                className="amount-input"
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="org_description">What the organisation does</label>
            <textarea
              id="org_description"
              rows={4}
              value={form.org_description}
              onChange={set("org_description")}
              placeholder="Brief description of the organisation's work, geography, and mode of operation..."
              required
            />
          </div>

          <div className="field field-concerns">
            <label htmlFor="concerns">
              Concerns and apprehensions
              <span className="field-hint">Be specific. This drives the tone of the note.</span>
            </label>
            <textarea
              id="concerns"
              rows={7}
              value={form.concerns}
              onChange={set("concerns")}
              placeholder="What concerns do you have about this organisation or application? Scale, governance, track record, financial management, unclear mandate..."
              required
            />
            <span className={`char-count ${concernsLen > 1000 ? "char-warn" : ""}`}>
              {concernsLen} characters
            </span>
          </div>

          <div className="field">
            <label>Recommendation</label>
            <div className="radio-group">
              {recommendations.map((r) => (
                <label key={r} className="radio-label">
                  <input
                    type="radio"
                    name="recommendation"
                    value={r}
                    checked={form.recommendation === r}
                    onChange={set("recommendation")}
                  />
                  <span>{r}</span>
                </label>
              ))}
            </div>
          </div>

          {error && <p className="error-msg">{error}</p>}

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? <><Spinner /> Drafting...</> : "Generate Draft"}
          </button>
        </form>

        {(draft || loading) && (
          <section className="output-section" ref={outputRef}>
            <div className="output-header">
              <h2>Draft</h2>
              {draft && (
                <div className="output-actions">
                  <button className="btn-secondary" onClick={handleCopy}>
                    {copied ? "Copied!" : "Copy"}
                  </button>
                  {token && (
                    <button
                      className="btn-secondary btn-save"
                      onClick={handleSaveReference}
                      disabled={saving}
                    >
                      {saving ? "Saving..." : "Save as Reference"}
                    </button>
                  )}
                </div>
              )}
            </div>
            {loading ? (
              <div className="output-loading"><Spinner /> <span>Generating draft...</span></div>
            ) : (
              <textarea
                className="draft-output"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={16}
                spellCheck={false}
              />
            )}
            {saveStatus && <p className={`save-status ${saveStatus.includes("failed") ? "save-error" : "save-ok"}`}>{saveStatus}</p>}
          </section>
        )}
      </main>
    </div>
  );
}

// ── Admin view ────────────────────────────────────────────────────────────────
function AdminView() {
  const [token, setToken] = useState(() => localStorage.getItem("reviewer_token") || "");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [docCount, setDocCount] = useState(0);
  const [uploadFile, setUploadFile] = useState(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [styleNotes, setStyleNotes] = useState("");
  const [styleNotesSaved, setStyleNotesSaved] = useState("");
  const [styleBusy, setStyleBusy] = useState(false);

  const authHeaders = useCallback(() => ({
    Authorization: `Bearer ${token}`,
  }), [token]);

  const loadDocuments = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(API + "/documents", { headers: authHeaders() });
      if (!res.ok) { if (res.status === 401) handleAuthExpiry(); return; }
      const data = await res.json();
      setDocuments(data.documents || []);
    } catch { }
  }, [token, authHeaders]);

  const loadDocCount = useCallback(async () => {
    const res = await fetch(API + "/doc-count").then(r => r.json()).catch(() => ({}));
    setDocCount(res.count ?? 0);
  }, []);

  const loadStyleNotes = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(API + "/style-notes", { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      setStyleNotes(data.notes || "");
    } catch { }
  }, [token, authHeaders]);

  const handleAuthExpiry = () => {
    localStorage.removeItem("reviewer_token");
    setToken("");
  };

  useEffect(() => {
    if (token) {
      loadDocuments();
      loadDocCount();
      loadStyleNotes();
    }
  }, [token, loadDocuments, loadDocCount, loadStyleNotes]);

  useEffect(() => {
    const handler = () => handleAuthExpiry();
    window.addEventListener("auth-expired", handler);
    return () => window.removeEventListener("auth-expired", handler);
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError("");
    try {
      const res = await fetch(API + "/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) { setLoginError("Incorrect password."); return; }
      const data = await res.json();
      localStorage.setItem("reviewer_token", data.token);
      setToken(data.token);
      setPassword("");
    } catch {
      setLoginError("Login failed. Check network connection.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch(API + "/admin/logout", {
      method: "POST",
      headers: authHeaders(),
    }).catch(() => {});
    localStorage.removeItem("reviewer_token");
    setToken("");
    setDocuments([]);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;
    setBusy(true);
    setStatus("");
    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
      const res = await fetch(API + "/upload-document", {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Error ${res.status}`);
      }
      const data = await res.json();
      setStatus(`Uploaded "${data.filename}" (${data.chunks_added} chunks indexed)`);
      setUploadFile(null);
      e.target.reset();
      await Promise.all([loadDocuments(), loadDocCount()]);
    } catch (err) {
      setStatus(`Upload failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStyleNotes = async () => {
    setStyleBusy(true);
    setStyleNotesSaved("");
    try {
      const res = await fetch(API + "/style-notes", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ notes: styleNotes }),
      });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      setStyleNotesSaved("Saved. Will apply to all future drafts.");
      setTimeout(() => setStyleNotesSaved(""), 4000);
    } catch (err) {
      setStyleNotesSaved(`Save failed: ${err.message}`);
    } finally {
      setStyleBusy(false);
    }
  };

  const handleReindex = async () => {
    if (!window.confirm("Re-index all documents? This may take a moment.")) return;
    setBusy(true);
    setStatus("");
    try {
      const res = await fetch(API + "/reindex", {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      setStatus(`Re-index complete: ${data.chunks_indexed} chunks indexed.`);
      await Promise.all([loadDocuments(), loadDocCount()]);
    } catch (err) {
      setStatus(`Re-index failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const folderLabel = { originals: "Originals", feedback: "Feedback", uploads: "Uploads" };
  const grouped = documents.reduce((acc, doc) => {
    if (!acc[doc.folder]) acc[doc.folder] = [];
    acc[doc.folder].push(doc);
    return acc;
  }, {});

  return (
    <div className="view admin-view">
      <header className="app-header">
        <div>
          <h1>Admin Panel</h1>
          <p className="subtitle">Reference document management</p>
        </div>
        <a className="btn-link" href="/">← Draft tool</a>
      </header>

      {!token ? (
        <main className="main-content">
          <div className="login-card">
            <h2>Reviewer login</h2>
            <form onSubmit={handleLogin}>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              {loginError && <p className="error-msg">{loginError}</p>}
              <button type="submit" className="btn-primary" disabled={loggingIn}>
                {loggingIn ? <><Spinner /> Logging in...</> : "Log in"}
              </button>
            </form>
          </div>
        </main>
      ) : (
        <main className="main-content">
          <div className="admin-toolbar">
            <span className="badge badge-reviewer">Logged in as reviewer</span>
            <div className="admin-toolbar-right">
              <span className="doc-count-label">{docCount} chunks in index</span>
              <button className="btn-secondary" onClick={handleReindex} disabled={busy}>
                {busy ? <><Spinner /> Working...</> : "Re-index all"}
              </button>
              <button className="btn-secondary btn-logout" onClick={handleLogout}>Log out</button>
            </div>
          </div>

          {status && (
            <p className={`status-msg ${status.toLowerCase().includes("fail") ? "save-error" : "save-ok"}`}>
              {status}
            </p>
          )}

          <section className="admin-section">
            <h2>Upload document</h2>
            <p className="section-hint">Accepted: .txt, .pdf, .md — added to the uploads pool and indexed immediately.</p>
            <form className="upload-form" onSubmit={handleUpload}>
              <input
                type="file"
                accept=".txt,.pdf,.md"
                onChange={(e) => setUploadFile(e.target.files[0] || null)}
                required
              />
              <button type="submit" className="btn-primary" disabled={busy || !uploadFile}>
                {busy ? <><Spinner /> Uploading...</> : "Upload & Index"}
              </button>
            </form>
          </section>

          <section className="admin-section">
            <h2>Style prompt</h2>
            <p className="section-hint">
              Appended to the hardcoded rules on every generation. Use this for organisation-specific
              guidance: geography, language register, preferred structure, forbidden phrases, etc.
              Leave blank to use only the default rules.
            </p>
            <textarea
              className="style-notes-editor"
              rows={8}
              value={styleNotes}
              onChange={(e) => setStyleNotes(e.target.value)}
              placeholder={"Examples:\n- We fund in South Asia only. Note if the organisation works outside this geography.\n- Use British English spelling.\n- Always name the city or state the organisation operates in.\n- Do not mention the organisation's founding year unless it is directly relevant to the concern."}
              spellCheck={false}
            />
            <div className="style-notes-footer">
              {styleNotesSaved && (
                <span className={`save-status ${styleNotesSaved.includes("failed") ? "save-error" : "save-ok"}`}>
                  {styleNotesSaved}
                </span>
              )}
              <button
                className="btn-primary"
                onClick={handleSaveStyleNotes}
                disabled={styleBusy}
              >
                {styleBusy ? <><Spinner /> Saving...</> : "Save style prompt"}
              </button>
            </div>
          </section>

          <section className="admin-section">
            <h2>Reference documents</h2>
            {documents.length === 0 ? (
              <p className="empty-state">No documents found in any folder.</p>
            ) : (
              ["originals", "feedback", "uploads"].map((folder) =>
                grouped[folder]?.length ? (
                  <div key={folder} className="doc-group">
                    <h3>{folderLabel[folder]} <span className="doc-group-count">{grouped[folder].length}</span></h3>
                    <table className="doc-table">
                      <thead>
                        <tr><th>Filename</th><th>Size</th><th>Modified</th></tr>
                      </thead>
                      <tbody>
                        {grouped[folder].map((doc) => (
                          <tr key={doc.filename}>
                            <td>{doc.filename}</td>
                            <td>{doc.size_kb} KB</td>
                            <td>{new Date(doc.modified).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null
              )
            )}
          </section>
        </main>
      )}
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────────────────────
function App() {
  const [view, setView] = useState(
    window.location.pathname.startsWith("/admin") ? "admin" : "draft"
  );
  const [token, setToken] = useState(() => localStorage.getItem("reviewer_token") || "");
  const [showLoginOverlay, setShowLoginOverlay] = useState(false);
  const [overlayPassword, setOverlayPassword] = useState("");
  const [overlayError, setOverlayError] = useState("");
  const [overlayBusy, setOverlayBusy] = useState(false);

  useEffect(() => {
    const handler = () => {
      setToken("");
    };
    window.addEventListener("auth-expired", handler);
    return () => window.removeEventListener("auth-expired", handler);
  }, []);

  useEffect(() => {
    const onPop = () => {
      setView(window.location.pathname.startsWith("/admin") ? "admin" : "draft");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const handleOverlayLogin = async (e) => {
    e.preventDefault();
    setOverlayBusy(true);
    setOverlayError("");
    try {
      const res = await fetch(API + "/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: overlayPassword }),
      });
      if (!res.ok) { setOverlayError("Incorrect password."); return; }
      const data = await res.json();
      localStorage.setItem("reviewer_token", data.token);
      setToken(data.token);
      setShowLoginOverlay(false);
      setOverlayPassword("");
    } catch {
      setOverlayError("Login failed.");
    } finally {
      setOverlayBusy(false);
    }
  };

  return (
    <>
      {view === "admin" ? (
        <AdminView />
      ) : (
        <DraftView
          token={token}
          onNeedLogin={() => setShowLoginOverlay(true)}
        />
      )}

      {showLoginOverlay && (
        <div className="overlay-backdrop" onClick={() => setShowLoginOverlay(false)}>
          <div className="overlay-card" onClick={(e) => e.stopPropagation()}>
            <h2>Reviewer login</h2>
            <p className="section-hint">Log in to enable "Save as Reference".</p>
            <form onSubmit={handleOverlayLogin}>
              <div className="field">
                <label htmlFor="overlay-pw">Password</label>
                <input
                  id="overlay-pw"
                  type="password"
                  value={overlayPassword}
                  onChange={(e) => setOverlayPassword(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              {overlayError && <p className="error-msg">{overlayError}</p>}
              <div className="overlay-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowLoginOverlay(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={overlayBusy}>
                  {overlayBusy ? <><Spinner /> Logging in...</> : "Log in"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
