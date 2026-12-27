import React, { useState, type FormEvent } from "react";
import { Cloud, Globe, Loader2, Lock, Mail, ShieldCheck, Sparkles } from "lucide-react";
import type { AuthUser, Language } from "./types.ts";

export interface CloudAuthController {
  user: AuthUser | null;
  supabaseEnabled: boolean;
  error: string;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
}

export interface PublicAuthGateProps {
  auth: CloudAuthController;
  lang: Language | string;
  onToggleLang: () => void;
}

export default function PublicAuthGate({ auth, lang, onToggleLang }: PublicAuthGateProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isAr = lang === "ar";

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email.trim() || !password || submitting) return;
    setSubmitting(true);
    try {
      await auth.signInWithEmail(email.trim(), password);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        background:
          "radial-gradient(circle at top right, rgba(124,92,255,0.22), transparent 45%), radial-gradient(circle at bottom left, rgba(52,211,153,0.14), transparent 40%), #090b12"
      }}
      dir={isAr ? "rtl" : "ltr"}
    >
      <section
        className="settings-modal"
        style={{
          width: "100%",
          maxWidth: "460px",
          padding: "28px",
          borderRadius: "20px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.6)"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span
              style={{
                width: "38px",
                height: "38px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, #7c5cff, #38bdf8)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
                color: "#fff",
                fontSize: "0.95rem"
              }}
            >
              ML
            </span>
            <div>
              <div style={{ fontWeight: 800, fontSize: "1.05rem" }}>Media Ledger</div>
              <div style={{ fontSize: "0.75rem", opacity: 0.7 }}>
                {isAr ? "سجل الأفلام والمسلسلات والأنمي الخاص بك" : "Your Private Movies, TV & Anime Hub"}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={onToggleLang}
            style={{ padding: "6px 10px", fontSize: "0.78rem" }}
          >
            <Globe size={14} />
            <span>{isAr ? "EN" : "العربية"}</span>
          </button>
        </div>

        <h1 style={{ fontSize: "1.35rem", fontWeight: 800, margin: "0 0 8px" }}>
          {isAr ? "سجّل دخولك مرة واحدة فقط" : "Sign in once to start"}
        </h1>
        <p style={{ fontSize: "0.86rem", opacity: 0.8, lineHeight: 1.6, margin: "0 0 18px" }}>
          {isAr
            ? "لحماية خصوصيتك ومنع اختلاط قوائم المستخدمين، لكل شخص حسابه ومكتبته السحابية المستقلة. تسجل الدخول مرة واحدة وتبقى جلستك نشطة تلقائياً لمدة سنة."
            : "Every user gets a private, isolated cloud library so watchlists never mix. Sign in once and stay logged in automatically for a full year."}
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "8px",
            marginBottom: "18px",
            fontSize: "0.76rem"
          }}
        >
          <div style={{ padding: "10px", borderRadius: "10px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", gap: "7px" }}>
            <ShieldCheck size={15} style={{ color: "#34d399", flexShrink: 0 }} />
            <span>{isAr ? "مكتبة خاصة 100%" : "100% Private"}</span>
          </div>
          <div style={{ padding: "10px", borderRadius: "10px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", gap: "7px" }}>
            <Cloud size={15} style={{ color: "#38bdf8", flexShrink: 0 }} />
            <span>{isAr ? "حفظ سحابي تلقائي" : "Auto Cloud Sync"}</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "12px" }}>
          <label style={{ display: "grid", gap: "5px", fontSize: "0.82rem" }}>
            <span style={{ display: "flex", alignItems: "center", gap: "6px", opacity: 0.85 }}>
              <Mail size={14} /> {isAr ? "البريد الإلكتروني (Gmail أو أي إيميل)" : "Email address"}
            </span>
            <input
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              style={{
                padding: "11px 13px",
                borderRadius: "10px",
                border: "1px solid rgba(255,255,255,0.16)",
                background: "rgba(255,255,255,0.05)",
                color: "inherit",
                fontSize: "0.92rem"
              }}
            />
          </label>

          <label style={{ display: "grid", gap: "5px", fontSize: "0.82rem" }}>
            <span style={{ display: "flex", alignItems: "center", gap: "6px", opacity: 0.85 }}>
              <Lock size={14} /> {isAr ? "كلمة المرور (6 أحرف على الأقل)" : "Password (min 6 characters)"}
            </span>
            <input
              type="password"
              required
              minLength={6}
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={{
                padding: "11px 13px",
                borderRadius: "10px",
                border: "1px solid rgba(255,255,255,0.16)",
                background: "rgba(255,255,255,0.05)",
                color: "inherit",
                fontSize: "0.92rem"
              }}
            />
          </label>

          {auth.error && (
            <div style={{ padding: "10px 12px", borderRadius: "10px", background: "rgba(239,68,68,0.16)", border: "1px solid rgba(239,68,68,0.35)", color: "#fca5a5", fontSize: "0.82rem" }}>
              {auth.error}
            </div>
          )}

          <button
            type="submit"
            className="button button-primary"
            disabled={submitting}
            style={{ width: "100%", justifyContent: "center", padding: "12px", fontSize: "0.94rem", marginTop: "4px" }}
          >
            {submitting ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            <span>
              {submitting
                ? isAr ? "جاري الدخول..." : "Signing in..."
                : isAr ? "دخول / إنشاء حساب جديد تلقائياً" : "Sign in / Create account"}
            </span>
          </button>
        </form>

        <p style={{ fontSize: "0.75rem", opacity: 0.65, textAlign: "center", marginTop: "14px", marginBottom: 0 }}>
          {isAr
            ? "إذا لم يكن لديك حساب من قبل، سيتم إنشاؤه تلقائياً بنفس الإيميل وكلمة المرور."
            : "New here? Your account is created automatically on first sign-in."}
        </p>
      </section>
    </div>
  );
}
