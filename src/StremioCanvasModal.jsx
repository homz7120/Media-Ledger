import React, { useEffect, useState } from "react";
import { Check, CheckCircle2, Loader2, LogOut, RefreshCw, Tv, X } from "lucide-react";
import {
  buildMediaStremioDiff,
  clearStremioIgnored,
  fetchStremioWatched,
  ignoreStremioProposals,
  STREMIO_AUTH_KEY_STORAGE,
  STREMIO_EMAIL_STORAGE,
  stremioLogin
} from "./stremioSync.js";

const CAT_LABELS = { movie: "فيلم", tv: "مسلسل", anime: "أنمي" };

export default function StremioCanvasModal({ library, initialDiff, onDiffUpdated, onApply, onClose }) {
  const [authKey, setAuthKey] = useState(() => localStorage.getItem(STREMIO_AUTH_KEY_STORAGE) || "");
  const [emailSaved, setEmailSaved] = useState(() => localStorage.getItem(STREMIO_EMAIL_STORAGE) || "");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [diff, setDiff] = useState(initialDiff || null);
  const [selUpd, setSelUpd] = useState(() => new Set((initialDiff?.updates || []).map((u) => u.libraryId)));
  const [selNew, setSelNew] = useState(() => new Set((initialDiff?.newItems || []).map((n) => n.stremioId)));

  useEffect(() => {
    if (initialDiff) {
      setDiff(initialDiff);
      setSelUpd(new Set(initialDiff.updates.map((u) => u.libraryId)));
      setSelNew(new Set(initialDiff.newItems.map((n) => n.stremioId)));
    }
  }, [initialDiff]);

  const runSync = async (key) => {
    setLoading(true);
    setError("");
    try {
      const { items } = await fetchStremioWatched(key);
      const computed = buildMediaStremioDiff(items, library);
      setDiff(computed);
      setSelUpd(new Set(computed.updates.map((u) => u.libraryId)));
      setSelNew(new Set(computed.newItems.map((n) => n.stremioId)));
      onDiffUpdated?.(computed);
    } catch (err) {
      setError(err?.message || "تعذر جلب مكتبة Stremio.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const session = await stremioLogin(emailInput.trim(), passwordInput);
      localStorage.setItem(STREMIO_AUTH_KEY_STORAGE, session.authKey);
      localStorage.setItem(STREMIO_EMAIL_STORAGE, session.email);
      setAuthKey(session.authKey);
      setEmailSaved(session.email);
      setPasswordInput("");
      await runSync(session.authKey);
    } catch (err) {
      setError(err?.message || "فشل تسجيل الدخول إلى Stremio.");
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(STREMIO_AUTH_KEY_STORAGE);
    localStorage.removeItem(STREMIO_EMAIL_STORAGE);
    setAuthKey("");
    setEmailSaved("");
    setDiff(null);
    onDiffUpdated?.(null);
  };

  const updates = diff?.updates || [];
  const newItems = diff?.newItems || [];
  const totalCount = updates.length + newItems.length;
  const chosenUpdates = updates.filter((u) => selUpd.has(u.libraryId));
  const chosenNew = newItems.filter((n) => selNew.has(n.stremioId));
  const selectedTotal = chosenUpdates.length + chosenNew.length;

  const handleDismissAll = () => {
    if (totalCount > 0) {
      ignoreStremioProposals(updates, newItems);
      const cleared = { ...diff, updates: [], newItems: [] };
      setDiff(cleared);
      onDiffUpdated?.(cleared);
    }
    onClose();
  };

  const handleApply = () => {
    if (selectedTotal === 0) return;
    const skippedUpd = updates.filter((u) => !selUpd.has(u.libraryId));
    const skippedNew = newItems.filter((n) => !selNew.has(n.stremioId));
    onApply(chosenUpdates, chosenNew);
    if (skippedUpd.length > 0 || skippedNew.length > 0) {
      ignoreStremioProposals(skippedUpd, skippedNew);
    }
    const cleared = { ...diff, updates: [], newItems: [] };
    setDiff(cleared);
    onDiffUpdated?.(cleared);
    onClose();
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="settings-modal" style={{ maxWidth: "700px" }} role="dialog" aria-modal="true" aria-label="Stremio Review Canvas">
        <div className="settings-heading">
          <div>
            <p className="eyebrow"><Tv size={13} /> STREMIO REVIEW CANVAS</p>
            <h2>مزامنة Stremio (أفلام، مسلسلات، أنمي)</h2>
            <p>يقرأ الأعمال والحلقات المعلّمة بـ صح ✓ فقط — لا يُنقص أي تقدم، ويسألك قبل التطبيق.</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>

        {!authKey ? (
          <form onSubmit={handleLogin} style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="البريد الإلكتروني في Stremio"
              style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit" }}
            />
            <input
              type="password"
              required
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="كلمة المرور"
              style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit" }}
            />
            <button type="submit" disabled={loading} className="button button-primary" style={{ justifyContent: "center" }}>
              {loading ? <Loader2 size={15} className="spin" /> : <Tv size={15} />}
              <span>{loading ? "جارٍ الاتصال والفحص..." : "تسجيل الدخول وفحص الجديد"}</span>
            </button>
          </form>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "12px", padding: "10px 12px", borderRadius: "12px", background: "rgba(255,255,255,0.04)" }}>
            <span style={{ fontSize: "0.82rem" }}>الحساب: <b>{emailSaved || "Stremio"}</b></span>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button type="button" className="button button-secondary" disabled={loading} onClick={() => runSync(authKey)}>
                {loading ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} فحص الآن
              </button>
              <button type="button" className="button button-secondary" disabled={loading} onClick={() => { clearStremioIgnored(); runSync(authKey); }}>
                إعادة ضبط المتجاهَل
              </button>
              <button type="button" className="button button-secondary" onClick={handleLogout}>
                <LogOut size={14} /> فصل
              </button>
            </div>
          </div>
        )}

        {error && (
          <div style={{ marginTop: "10px", padding: "10px 12px", borderRadius: "10px", background: "rgba(225,29,72,0.18)", border: "1px solid rgba(244,63,94,0.4)", fontSize: "0.8rem" }}>
            {error}
          </div>
        )}

        {diff && (
          <div style={{ marginTop: "14px", maxHeight: "340px", overflowY: "auto", display: "grid", gap: "10px" }}>
            {totalCount === 0 ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "14px", borderRadius: "12px", background: "rgba(16,185,129,0.12)" }}>
                <CheckCircle2 size={18} />
                <span style={{ fontSize: "0.85rem" }}>مكتبتك محدّثة بالكامل! لا توجد أعمال أو حلقات جديدة معلّمة بصح ✓.</span>
              </div>
            ) : (
              <>
                {updates.length > 0 && (
                  <div style={{ display: "grid", gap: "6px" }}>
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, opacity: 0.85 }}>تحديث أعمال موجودة ({updates.length})</div>
                    {updates.map((u) => (
                      <label key={u.libraryId} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 10px", borderRadius: "10px", background: "rgba(255,255,255,0.04)", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={selUpd.has(u.libraryId)}
                          onChange={() => setSelUpd((prev) => { const n = new Set(prev); n.has(u.libraryId) ? n.delete(u.libraryId) : n.add(u.libraryId); return n; })}
                        />
                        {u.poster && <img src={u.poster} alt="" style={{ width: "32px", height: "46px", objectFit: "cover", borderRadius: "6px" }} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>{u.title}</div>
                          <div style={{ fontSize: "0.75rem", opacity: 0.78 }}>
                            {CAT_LABELS[u.category] || u.category} · {u.currentWatched} ← <b>{u.proposedWatched}</b> (+{u.delta})
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                )}

                {newItems.length > 0 && (
                  <div style={{ display: "grid", gap: "6px" }}>
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, opacity: 0.85 }}>أعمال جديدة معلّمة بصح ✓ ({newItems.length})</div>
                    {newItems.map((n) => (
                      <label key={n.stremioId} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 10px", borderRadius: "10px", background: "rgba(255,255,255,0.04)", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={selNew.has(n.stremioId)}
                          onChange={() => setSelNew((prev) => { const s = new Set(prev); s.has(n.stremioId) ? s.delete(n.stremioId) : s.add(n.stremioId); return s; })}
                        />
                        {n.poster && <img src={n.poster} alt="" style={{ width: "32px", height: "46px", objectFit: "cover", borderRadius: "6px" }} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>{n.title}</div>
                          <div style={{ fontSize: "0.75rem", opacity: 0.78 }}>
                            {CAT_LABELS[n.category] || n.category} · ✓ {n.watchedCount} {n.category === "movie" ? "(مكتمل)" : "حلقة"}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {totalCount > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", marginTop: "14px", flexWrap: "wrap" }}>
            <button type="button" className="button button-secondary" onClick={handleDismissAll}>
              تجاهل الكل (لا تقترحها مجدداً)
            </button>
            <button type="button" className="button button-primary" disabled={selectedTotal === 0} onClick={handleApply}>
              <Check size={15} /> تطبيق المحدد ({selectedTotal})
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
