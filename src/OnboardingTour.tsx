import React, { useState } from "react";
import { BarChart3, Bot, Check, ChevronLeft, ChevronRight, Compass, Sparkles, Upload, X, type LucideIcon } from "lucide-react";
import type { Language } from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

interface TourStep {
  icon: LucideIcon;
  title: string;
  body: string;
}

const STEPS_AR: TourStep[] = [
  {
    icon: Sparkles,
    title: "أهلاً بك في Media Ledger!",
    body: "مساحتك الخاصة لمتابعة الأفلام والمسلسلات والأنمي في مكان واحد، مع حفظ سحابي تلقائي ومكتبة خاصة بك وحدك."
  },
  {
    icon: Compass,
    title: "بحث عالمي من 6 منصات معاً",
    body: "ابحث بأي اسم (عربي أو إنجليزي) في شريط البحث العلوي وسنجلب لك النتائج فوراً من IMDb وAniList وJikan وTVmaze وKitsu وTMDB."
  },
  {
    icon: Upload,
    title: "انقل تقدمك من Stremio وNetflix وAniList",
    body: "من زر «استيراد» أو «مزامنة Stremio» في الأعلى، يمكنك ربط Stremio (يلتقط حتى الحلقات التي فتحتها جزئياً) أو استيراد قوائمك من AniList وNetflix وIMDb وLetterboxd وMAL."
  },
  {
    icon: BarChart3,
    title: "إحصاءاتك واقتراحات ذكية لذوقك",
    body: "كلما أضفت أعمالاً شاهدتها، يعرض لك قسم «الإحصاءات» ساعات مشاهدتك وأكثر تصنيفاتك، وتقترح لك الرئيسية أعمالاً جديدة تشبه ذوقك تماماً."
  },
  {
    icon: Bot,
    title: "المساعد الذكي وجدولة المشاهدة",
    body: "افتح «المساعد الذكي» من الأعلى ليساعدك في إضافة الأعمال وتحديث الحلقات وتنظيم جدول مشاهدتك اليومي، وكل شيء يُحفظ سحابياً تلقائياً."
  }
];

const STEPS_EN: TourStep[] = [
  {
    icon: Sparkles,
    title: "Welcome to Media Ledger!",
    body: "Your private hub to track Movies, TV Series, and Anime in one place — with automatic 1-year cloud sync."
  },
  {
    icon: Compass,
    title: "6-Platform Global Search",
    body: "Search any title in English or Arabic in the top bar to pull live results from IMDb, AniList, Jikan, TVmaze, Kitsu, and TMDB."
  },
  {
    icon: Upload,
    title: "Import from Stremio, Netflix & AniList",
    body: "Use the Import or Stremio buttons in the top bar to sync Stremio (even partially watched episodes), AniList usernames, or Netflix / IMDb / Letterboxd / MAL exports."
  },
  {
    icon: BarChart3,
    title: "Watch Analytics & Smart Picks",
    body: "Visit Analytics in the sidebar to see estimated watch hours, top genres, and milestones — while Home curates recommendations tailored to what you watched."
  },
  {
    icon: Bot,
    title: "AI Supervisor & Cloud Save",
    body: "Use the AI Supervisor to update progress or build a daily watch schedule. Everything syncs privately to your account automatically."
  }
];

export interface OnboardingTourProps {
  lang: Language | string;
  onClose: () => void;
}

export default function OnboardingTour({ lang, onClose }: OnboardingTourProps) {
  useModalBehavior(true, onClose);
  const isAr = lang === "ar";
  const steps = isAr ? STEPS_AR : STEPS_EN;
  const [index, setIndex] = useState(0);
  const current = steps[index];
  const Icon = current.icon;
  const isLast = index === steps.length - 1;

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label="Guided Tour" style={{ maxWidth: "480px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
          <span className="eyebrow" style={{ margin: 0 }}>
            {isAr ? `جولة تعريفية · ${index + 1} من ${steps.length}` : `QUICK TOUR · ${index + 1} OF ${steps.length}`}
          </span>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Skip tour"><X size={18} /></button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "14px", marginBottom: "14px" }}>
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "16px",
              background: "linear-gradient(135deg, rgba(124,92,255,0.28), rgba(56,189,248,0.22))",
              border: "1px solid rgba(124,92,255,0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0
            }}
          >
            <Icon size={24} />
          </div>
          <h2 style={{ margin: 0, fontSize: "1.2rem" }}>{current.title}</h2>
        </div>

        <p style={{ fontSize: "0.9rem", lineHeight: 1.7, opacity: 0.86, margin: "0 0 20px" }}>
          {current.body}
        </p>

        <div style={{ display: "flex", gap: "6px", justifyContent: "center", marginBottom: "18px" }}>
          {steps.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Step ${i + 1}`}
              style={{
                width: i === index ? "24px" : "8px",
                height: "8px",
                borderRadius: "999px",
                border: "none",
                cursor: "pointer",
                transition: "all 0.2s",
                background: i === index ? "#7c5cff" : "rgba(255,255,255,0.22)"
              }}
            />
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => (index > 0 ? setIndex(index - 1) : onClose())}
          >
            {index > 0 ? (isAr ? "السابق" : "Back") : (isAr ? "تخطي" : "Skip")}
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => (isLast ? onClose() : setIndex(index + 1))}
          >
            {isLast ? <Check size={15} /> : isAr ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
            <span>{isLast ? (isAr ? "ابدأ الآن!" : "Get Started!") : (isAr ? "التالي" : "Next")}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
