import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wrench,
  X
} from "lucide-react";
import type { LibraryAuditIssue, LibraryAuditReport } from "./libraryAudit.ts";
import type { Language } from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

export interface LibraryAuditModalProps {
  report: LibraryAuditReport;
  lang: Language;
  canUndo: boolean;
  onApplySafeFixes: () => void;
  onApplyIssueFix: (issue: LibraryAuditIssue) => void;
  onUndoLastFix: () => void;
  onOpenEntry?: (entryId: string) => void;
  onClose: () => void;
}

type AuditFilter = "all" | "safe" | "review";

export default function LibraryAuditModal({
  report,
  lang,
  canUndo,
  onApplySafeFixes,
  onApplyIssueFix,
  onUndoLastFix,
  onOpenEntry,
  onClose
}: LibraryAuditModalProps) {
  useModalBehavior(true, onClose);
  const isAr = lang === "ar";
  const [filter, setFilter] = useState<AuditFilter>("all");

  const filteredIssues = useMemo(() => {
    if (filter === "safe") return report.issues.filter((i) => i.safeAutoFix);
    if (filter === "review") return report.issues.filter((i) => !i.safeAutoFix);
    return report.issues;
  }, [report.issues, filter]);

  const scoreColor =
    report.healthScore >= 85
      ? "#34d399"
      : report.healthScore >= 60
        ? "#fbbf24"
        : "#fb7185";

  const severityStyle = (severity: LibraryAuditIssue["severity"]) => {
    if (severity === "error") {
      return {
        bg: "rgba(244,63,94,0.12)",
        border: "rgba(244,63,94,0.35)",
        badgeBg: "rgba(244,63,94,0.22)",
        badgeColor: "#fda4af"
      };
    }
    if (severity === "warning") {
      return {
        bg: "rgba(245,158,11,0.1)",
        border: "rgba(245,158,11,0.32)",
        badgeBg: "rgba(245,158,11,0.2)",
        badgeColor: "#fcd34d"
      };
    }
    return {
      bg: "rgba(56,189,248,0.09)",
      border: "rgba(56,189,248,0.3)",
      badgeBg: "rgba(56,189,248,0.2)",
      badgeColor: "#7dd3fc"
    };
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="settings-modal"
        style={{ maxWidth: "740px", width: "min(96vw, 740px)" }}
        role="dialog"
        aria-modal="true"
        aria-label={isAr ? "مدقق وتصحيح المكتبة الذكي" : "Smart Library Audit & Correction"}
        dir={isAr ? "rtl" : "ltr"}
      >
        <div className="settings-heading">
          <div>
            <p className="eyebrow">
              <Wrench size={13} /> SMART LIBRARY AUDIT
            </p>
            <h2>{isAr ? "مدقق وتصحيح المكتبة الذكي" : "Smart Library Audit & Correction"}</h2>
            <p>
              {isAr
                ? "يكتشف تلقائياً الأعمال بدون تقدم، الحلقات الواحدة للمراجعة، الأنمي المصنف خطأً، المواسم الناقصة، والمكررات."
                : "Automatically detects zero-progress Watching items, 1-episode reviews, misclassified anime, partial seasons, and duplicates."}
            </p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            marginTop: "14px",
            padding: "12px 14px",
            borderRadius: "12px",
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.09)"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                minWidth: "54px",
                height: "54px",
                borderRadius: "14px",
                display: "grid",
                placeItems: "center",
                fontWeight: 800,
                fontSize: "1.1rem",
                background: `${scoreColor}1f`,
                border: `1px solid ${scoreColor}66`,
                color: scoreColor
              }}
            >
              {report.healthScore}%
            </div>
            <div style={{ display: "grid", gap: "3px" }}>
              <b style={{ fontSize: "0.92rem" }}>
                {report.totalIssues === 0
                  ? (isAr ? "مكتبتك نظيفة ومنظمة بالكامل!" : "Your library is completely healthy!")
                  : (isAr ? `تم رصد ${report.totalIssues} ملاحظة للمراجعة` : `${report.totalIssues} issues detected`)}
              </b>
              <span style={{ fontSize: "0.76rem", opacity: 0.78 }}>
                {isAr
                  ? `${report.safeFixCount} قابلة للإصلاح الآمن · ${report.reviewCount} تحتاج قرارك`
                  : `${report.safeFixCount} safe auto-fixes · ${report.reviewCount} manual suggestions`}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="button button-primary"
            disabled={report.safeFixCount === 0}
            onClick={onApplySafeFixes}
          >
            <Sparkles size={14} />
            <span>
              {isAr
                ? `إصلاح المشاكل الآمنة تلقائياً (${report.safeFixCount})`
                : `Auto-fix safe issues (${report.safeFixCount})`}
            </span>
          </button>
        </div>

        {canUndo && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              marginTop: "10px",
              padding: "9px 12px",
              borderRadius: "10px",
              background: "rgba(245,158,11,0.12)",
              border: "1px solid rgba(245,158,11,0.32)",
              fontSize: "0.8rem"
            }}
          >
            <span>
              {isAr
                ? "تم تطبيق تصحيحات على مكتبتك — يمكنك التراجع عنها بضغطة واحدة."
                : "Audit corrections applied — you can revert them in one click."}
            </span>
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: "5px 10px", fontSize: "0.76rem" }}
              onClick={onUndoLastFix}
            >
              <Undo2 size={13} />
              <span>{isAr ? "تراجع عن التصحيح" : "Undo Fixes"}</span>
            </button>
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "12px" }}>
          {[
            { id: "all" as const, label: isAr ? `الكل (${report.totalIssues})` : `All (${report.totalIssues})` },
            { id: "safe" as const, label: isAr ? `إصلاح آمن تلقائي (${report.safeFixCount})` : `Safe Auto-Fix (${report.safeFixCount})` },
            { id: "review" as const, label: isAr ? `تحتاج مراجعة يدوية (${report.reviewCount})` : `Manual Review (${report.reviewCount})` }
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={filter === chip.id ? "button button-primary" : "button button-secondary"}
              style={{ padding: "5px 11px", fontSize: "0.75rem", borderRadius: "99px" }}
              onClick={() => setFilter(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div style={{ marginTop: "12px", maxHeight: "390px", overflowY: "auto", display: "grid", gap: "8px", paddingInlineEnd: "2px" }}>
          {filteredIssues.length === 0 ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "22px", borderRadius: "12px", background: "rgba(16,185,129,0.1)", fontSize: "0.86rem" }}>
              <CheckCircle2 size={18} style={{ color: "#34d399" }} />
              <span>
                {report.totalIssues === 0
                  ? (isAr ? "لا توجد أخطاء أو تعارضات في المكتبة حالياً." : "No issues or conflicts found in your library.")
                  : (isAr ? "لا توجد عناصر مطابقة لهذا الفلتر." : "No issues match this filter.")}
              </span>
            </div>
          ) : (
            filteredIssues.map((issue) => {
              const st = severityStyle(issue.severity);
              return (
                <div
                  key={issue.id}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    background: st.bg,
                    border: `1px solid ${st.border}`
                  }}
                >
                  <div style={{ flex: "1 1 260px", minWidth: 0, display: "grid", gap: "4px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
                      {issue.safeAutoFix ? (
                        <ShieldCheck size={14} style={{ color: "#34d399", flexShrink: 0 }} />
                      ) : (
                        <AlertTriangle size={14} style={{ color: "#7dd3fc", flexShrink: 0 }} />
                      )}
                      {onOpenEntry ? (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenEntry(issue.entryId);
                            onClose();
                          }}
                          style={{
                            background: "transparent",
                            border: "none",
                            padding: 0,
                            color: "inherit",
                            fontWeight: 700,
                            fontSize: "0.88rem",
                            cursor: "pointer",
                            textAlign: "start"
                          }}
                        >
                          {issue.title}
                        </button>
                      ) : (
                        <b style={{ fontSize: "0.88rem" }}>{issue.title}</b>
                      )}
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "99px",
                          fontSize: "0.69rem",
                          fontWeight: 600,
                          background: st.badgeBg,
                          color: st.badgeColor
                        }}
                      >
                        {issue.label}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: "0.76rem", opacity: 0.85, lineHeight: 1.45 }}>
                      {issue.detail}
                    </p>
                  </div>

                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ padding: "6px 11px", fontSize: "0.74rem", flexShrink: 0 }}
                    onClick={() => onApplyIssueFix(issue)}
                  >
                    <Wrench size={12} />
                    <span>{issue.fixLabel}</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
