import React, { useState, type FormEvent } from "react";
import { Cloud, CheckCircle2, Loader2, LogOut, Mail, Lock, X } from "lucide-react";
import type { CloudAuthController } from "./PublicAuthGate.tsx";
import { useModalBehavior } from "./useModalBehavior.ts";

export interface CloudSaveModalProps {
  auth: CloudAuthController;
  onClose: () => void;
}

export default function CloudSaveModal({ auth, onClose }: CloudSaveModalProps) {
  useModalBehavior(true, onClose);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email.trim() || !password || submitting) return;
    setSubmitting(true);
    try {
      const ok = await auth.signInWithEmail(email.trim(), password);
      if (ok) {
        setPassword("");
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label="Cloud Save">
        <div className="settings-heading">
          <div>
            <p className="eyebrow"><Cloud size={13} /> CLOUD SAVE</p>
            <h2>الحفظ السحابي</h2>
            <p>
              {auth.supabaseEnabled
                ? "● سحابة Supabase الدائمة متصلة ونشطة."
                : "حفظ دائم على جهازك + خادم الموقع (يدعم Supabase الدائمة عند ضبطها)."}
            </p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>

        {auth.user ? (
          <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "12px", borderRadius: "12px", border: "1px solid rgba(52,211,153,0.35)", background: "rgba(6,78,59,0.22)" }}>
              <CheckCircle2 size={18} />
              <div>
                <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>{auth.user.email}</div>
                <div style={{ fontSize: "0.78rem", opacity: 0.78 }}>متصل بالحفظ السحابي — تُحفظ مكتبتك تلقائياً لمدة سنة ولا تُحذف بياناتك أبداً.</div>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" className="button button-secondary" onClick={onClose}>إغلاق</button>
              <button
                type="button"
                className="button button-secondary"
                onClick={async () => { await auth.logout(); onClose(); }}
              >
                <LogOut size={15} /> تسجيل الخروج
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
            <label style={{ display: "grid", gap: "6px", fontSize: "0.82rem" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <Mail size={14} /> البريد الإلكتروني (Gmail أو أي بريد)
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="yourname@gmail.com"
                style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit" }}
              />
            </label>
            <label style={{ display: "grid", gap: "6px", fontSize: "0.82rem" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <Lock size={14} /> كلمة المرور (6 أحرف على الأقل)
              </span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit" }}
              />
            </label>
            {auth.error && (
              <div style={{ padding: "10px 12px", borderRadius: "10px", background: "rgba(225,29,72,0.18)", border: "1px solid rgba(244,63,94,0.4)", fontSize: "0.8rem" }}>
                {auth.error}
              </div>
            )}
            <button type="submit" disabled={submitting} className="button button-primary" style={{ justifyContent: "center" }}>
              {submitting ? <Loader2 size={15} className="spin" /> : <Cloud size={15} />}
              <span>{submitting ? "جارٍ الدخول والمزامنة..." : "دخول / إنشاء حساب سحابي"}</span>
            </button>
            <p style={{ fontSize: "0.75rem", opacity: 0.7, textAlign: "center", margin: 0 }}>
              أول مرة؟ يُنشأ الحساب تلقائياً. الجلسة تبقى مسجّلة لمدة سنة وبياناتك لا تُحذف أبداً.
            </p>
          </form>
        )}
      </section>
    </div>
  );
}
