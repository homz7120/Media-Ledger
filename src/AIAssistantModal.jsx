import React, { useMemo, useState } from "react";
import {
  Bot, Check, Clipboard, Download, LoaderCircle, Sparkles, Table2, WandSparkles, X
} from "lucide-react";

const PRESETS = [
  { id: "audit", label: "Audit tracking", question: "Audit my personal library. Find inconsistent episode progress, missing episode totals, completed series with incomplete counters, titles with missing metadata, and entries that may need attention. Do not invent missing data." },
  { id: "table", label: "Progress table", question: "Create a detailed Markdown table of my library with title, format, status, watched episodes, known total, progress percentage when calculable, and any data-quality notes. Mark unknown totals as unknown." },
  { id: "next", label: "What next?", question: "Recommend what I should continue or watch next using only my saved library data. Prioritize currently watching and unfinished titles, explain the reasoning, and do not assume I like a title just because its external rating is high." },
  { id: "stats", label: "Statistics", question: "Calculate a detailed personal watch report: titles by format and status, episodes logged, measurable progress where totals are known, and any important limitations. Keep movies separate from episode counts." }
];

const clean = (value, max = 160) => String(value ?? "").replace(/[|\r\n]+/g, " ").trim().slice(0, max);
const formatLabel = (value) => ({ movie: "Film", tv: "TV", anime: "Anime" })[value] || "Unknown";
const statusLabel = (value) => ({ watching: "Watching", planned: "Planned", completed: "Completed", dropped: "On hold" })[value] || "Unsorted";
const safeNum = (value) => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;

function makeLocalReport(question, entries) {
  const list = Array.isArray(entries) ? entries : [];
  const watching = list.filter((x) => x.watchStatus === "watching");
  const planned = list.filter((x) => x.watchStatus === "planned");
  const completed = list.filter((x) => x.watchStatus === "completed");
  const films = list.filter((x) => x.mediaType === "movie");
  const episodic = list.filter((x) => x.mediaType !== "movie");
  const logged = episodic.reduce((sum, x) => sum + safeNum(x.currentEpisode), 0);
  const known = episodic.filter((x) => safeNum(x.totalEpisodes) > 0);
  const knownTotal = known.reduce((sum, x) => sum + safeNum(x.totalEpisodes), 0);
  const flags = [];
  const rows = list.slice(0, 80).map((item) => {
    const watched = safeNum(item.currentEpisode);
    const total = safeNum(item.totalEpisodes);
    const pct = total > 0 ? Math.min(100, Math.round((watched / total) * 100)) : null;
    const notes = [];
    if (item.mediaType !== "movie" && total === 0) notes.push("total unknown");
    if (total > 0 && watched > total) notes.push("watched exceeds total");
    if (item.watchStatus === "completed" && item.mediaType !== "movie" && total > 0 && watched < total) notes.push("completed status below total");
    if (item.watchStatus === "watching" && total > 0 && watched >= total && total > 0) notes.push("counter complete; review status");
    if (!item.year) notes.push("year missing");
    if (notes.length) flags.push({ title: item.title, notes });
    return `| ${clean(item.title, 70) || "Untitled"} | ${formatLabel(item.mediaType)} | ${statusLabel(item.watchStatus)} | ${watched} / ${total > 0 ? total : "unknown"} | ${pct === null ? "—" : `${pct}%`} | ${notes.join("; ") || "—"} |`;
  });
  const counts = (type) => list.filter((x) => x.mediaType === type).length;
  const lines = [
    "# Media Ledger — local library review",
    "",
    "> Local audit based only on saved data. It does not verify episode counts against live sources and does not use a generative AI model.",
    "",
    "## Summary",
    `- **Saved titles:** ${list.length} (${films.length} films, ${counts("tv")} TV shows, ${counts("anime")} anime)`,
    `- **Status:** ${watching.length} watching · ${planned.length} planned · ${completed.length} completed · ${list.filter((x) => x.watchStatus === "dropped").length} on hold`,
    `- **Episodes logged:** ${logged}`,
    `- **Titles with known episode totals:** ${known.length} of ${episodic.length} episodic titles; ${knownTotal} known episodes across those titles`,
    `- **Items flagged for review:** ${flags.length}`,
    "",
    "## Library table",
    "| Title | Format | Status | Watched / total | Progress | Review notes |",
    "|---|---|---|---:|---:|---|",
    ...(rows.length ? rows : ["| Your library is empty | — | — | — | — | Add titles to start tracking |"]),
    list.length > 80 ? "" : null,
    list.length > 80 ? `_Showing the first 80 of ${list.length} titles. Filter/export the library for a complete report._` : null,
    "",
    "## Review notes",
    ...(flags.length ? flags.slice(0, 30).map((x) => `- **${clean(x.title)}:** ${x.notes.join(", ")}.`) : ["- No basic counter inconsistencies detected in the saved data. Missing episode totals may still need checking."]),
    "",
    `## Requested task\n${clean(question, 500) || "General library review"}`
  ].filter((x) => x !== null);
  return lines.join("\n");
}

export default function AIAssistantModal({ library = [], onClose }) {
  const [question, setQuestion] = useState(PRESETS[0].question);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [activePreset, setActivePreset] = useState("audit");
  const [copied, setCopied] = useState(false);
  const summary = useMemo(() => ({
    total: library.length,
    watching: library.filter((x) => x.watchStatus === "watching").length,
    missingTotals: library.filter((x) => x.mediaType !== "movie" && safeNum(x.totalEpisodes) === 0).length
  }), [library]);

  const run = async () => {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const media = library.slice(0, 100).map((item) => ({
        id: clean(item.id, 100),
        title: clean(item.title, 160),
        mediaType: clean(item.mediaType, 20),
        year: clean(item.year, 12),
        watchStatus: clean(item.watchStatus, 20),
        currentEpisode: safeNum(item.currentEpisode),
        totalEpisodes: safeNum(item.totalEpisodes),
        userScore: safeNum(item.userScore),
        externalRating: safeNum(item.rating),
        genres: Array.isArray(item.genres) ? item.genres.slice(0, 8).map((x) => clean(x, 40)) : [],
        updatedAt: clean(item.updatedAt, 40)
      }));
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ question: question.trim(), media, totalCount: library.length })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
      setResult({ ...payload, answer: payload.answer || makeLocalReport(question, library) });
    } catch (err) {
      setResult({
        mode: "local",
        answer: makeLocalReport(question, library),
        warning: "The assistant endpoint is unavailable, so this report was generated locally in your browser."
      });
      setError(err.message || "The assistant could not be reached; showing local analysis instead.");
    } finally { setBusy(false); }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result?.answer || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { setError("Clipboard access was blocked by the browser. Select the report text and copy it manually."); }
  };

  const download = () => {
    if (!result?.answer) return;
    const blob = new Blob([result.answer], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `media-ledger-review-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop assistant-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="assistant-modal" role="dialog" aria-modal="true" aria-labelledby="assistant-title">
        <header className="assistant-heading">
          <div className="assistant-mark"><WandSparkles size={20} /></div>
          <div className="assistant-heading-copy">
            <p className="eyebrow"><Sparkles size={12} /> PERSONAL LIBRARY PROCESSOR</p>
            <h2 id="assistant-title">Library intelligence<span>.</span></h2>
            <p>Audit counters, build a progress table, or ask for a review of your saved titles.</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close library assistant"><X size={19} /></button>
        </header>

        <div className="assistant-summary">
          <div><span>Saved titles</span><b>{summary.total}</b></div>
          <div><span>In progress</span><b>{summary.watching}</b></div>
          <div><span>Unknown episode totals</span><b>{summary.missingTotals}</b></div>
        </div>

        <div className="assistant-presets" aria-label="Library analysis tasks">
          {PRESETS.map((preset) => (
            <button key={preset.id} type="button" className={activePreset === preset.id ? "assistant-preset active" : "assistant-preset"} onClick={() => { setActivePreset(preset.id); setQuestion(preset.question); setError(""); }}>
              {preset.id === "table" ? <Table2 size={15} /> : preset.id === "audit" ? <Check size={15} /> : <Sparkles size={15} />}
              {preset.label}
            </button>
          ))}
        </div>

        <label className="assistant-question-label" htmlFor="assistant-question">What should I process?</label>
        <textarea id="assistant-question" className="assistant-question" value={question} onChange={(event) => { setQuestion(event.target.value); setActivePreset(""); }} rows={4} maxLength={1200} placeholder="Ask for a detailed table, a progress audit, or a recommendation…" />
        <div className="assistant-actions">
          <span className="assistant-privacy">Your private notes are not sent. Only basic title/progress fields are shared with the server.</span>
          <button className="button button-primary assistant-run" type="button" disabled={busy || !question.trim()} onClick={run}>{busy ? <LoaderCircle size={16} className="spin" /> : <Bot size={16} />}{busy ? "Processing…" : "Process library"}</button>
        </div>

        {error && <p className="assistant-inline-error">{error}</p>}
        {result && <section className="assistant-output">
          <div className="assistant-output-heading">
            <div><span className={result.mode === "gemini" ? "assistant-mode ai-mode" : "assistant-mode"}>{result.mode === "gemini" ? "Gemini AI" : "Local audit"}</span><h3>Your report</h3></div>
            <div className="assistant-output-actions"><button className="button button-secondary" type="button" onClick={copy}><Clipboard size={14} />{copied ? "Copied" : "Copy"}</button><button className="button button-secondary" type="button" onClick={download}><Download size={14} />Export .md</button></div>
          </div>
          {result.warning && <p className="assistant-warning">{result.warning}</p>}
          {result.truncated && <p className="assistant-warning">Only the first 100 saved titles were sent for analysis.</p>}
          <pre className="assistant-result">{result.answer}</pre>
        </section>}
        <footer className="assistant-footer"><span><ShieldCheckIconFallback /> Private-by-default review</span><span>Results are guidance; verify external episode counts before changing your records.</span></footer>
      </section>
    </div>
  );
}

function ShieldCheckIconFallback() {
  return <span className="assistant-privacy-dot" aria-hidden="true">✓</span>;
}
