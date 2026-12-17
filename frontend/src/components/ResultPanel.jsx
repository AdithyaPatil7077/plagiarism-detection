import { useState } from "react";
import CoverageBanner from "./CoverageBanner";

const pct = (v) => Math.round((v ?? 0) * 100);
const LEVEL = (s) => s >= 0.75
  ? { label: "HIGH SIMILARITY", color: "var(--danger)", bg: "rgba(239, 68, 68, 0.1)" }
  : s >= 0.45
    ? { label: "MODERATE SIMILARITY", color: "var(--warning)", bg: "rgba(245, 158, 11, 0.1)" }
    : { label: "LOW SIMILARITY", color: "var(--success)", bg: "rgba(16, 185, 129, 0.1)" };

export default function ResultPanel({ result, submitted }) {
  const matches = result.matches || [];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const currentMatch = matches[selectedIdx] || matches[0];

  if (!currentMatch) {
    const isEmptyLib = result.total_library_size === 0;
    return (
      <div style={{ padding: 40, textAlign: "center", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, color: "var(--text-muted)" }}>
        <CoverageBanner coverage={result.coverage} />
        <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text)", marginBottom: 8 }}>
          {isEmptyLib ? "Reference Library Is Empty" : "No Significant Matches Found"}
        </div>
        <p style={{ fontSize: 14 }}>
          {result.summary || (isEmptyLib
            ? "Add reference documents in the Library tab or switch to 1v1 Compare."
            : "No documents in the library matched this submission.")}
        </p>
      </div>
    );
  }

  const mainScore = currentMatch.overall_score ?? currentMatch.cosine_similarity ?? 0;
  const lvl = LEVEL(mainScore);

  const exportJson = () => {
    const payload = { submitted, generatedAt: new Date().toISOString(), ...result };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `plagscan-report-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 24, padding: 44, boxShadow: "var(--shadow)", transition: "all 0.3s ease" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
        <div>
          <h2 style={{ fontSize: 28, fontWeight: 800, marginBottom: 8, color: "var(--text)", letterSpacing: -1 }}>Analysis Results</h2>
          <p style={{ color: "var(--text-muted)", fontSize: 14 }}>
            Showing {matches.length} {matches.length === 1 ? "comparison" : "top matches"} for <strong>{submitted}</strong>
          </p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" onClick={exportJson} className="btn-secondary" style={{ fontSize: 13 }}>Export JSON</button>
          <button type="button" onClick={() => window.print()} className="btn-secondary" style={{ fontSize: 13 }}>Print / Save PDF</button>
        </div>
      </div>

      <CoverageBanner coverage={result.coverage} />

      {matches.length > 1 && (
        <div style={{ display: "flex", gap: 10, marginBottom: 36, overflowX: "auto", paddingBottom: 10 }}>
          {matches.map((m, i) => {
            const score = m.overall_score ?? m.cosine_similarity;
            return (
              <button key={i} type="button" onClick={() => setSelectedIdx(i)}
                style={{
                  padding: "12px 18px", borderRadius: 12, flexShrink: 0, border: "1px solid var(--border)",
                  background: selectedIdx === i ? "var(--bg)" : "transparent",
                  color: selectedIdx === i ? "var(--accent)" : "var(--text-dim)",
                  fontWeight: 700, transition: "all 0.2s", textAlign: "left"
                }}>
                <div style={{ fontSize: 10, textTransform: "uppercase", opacity: 0.7 }}>Match #{i + 1}</div>
                <div style={{ fontSize: 13 }}>{pct(score)}% - {m.title.slice(0, 24)}{m.title.length > 24 ? "..." : ""}</div>
              </button>
            );
          })}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 24, marginBottom: 40 }}>
        <div style={{ textAlign: "center", padding: 28, background: "var(--bg)", borderRadius: 20, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 800, marginBottom: 8, textTransform: "uppercase" }}>Overall Similarity VS {currentMatch.title}</div>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 68, fontWeight: 800, color: lvl.color, lineHeight: 1 }}>{pct(mainScore)}%</div>
          <div style={{ padding: "6px 16px", background: lvl.bg, color: lvl.color, borderRadius: 8, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginTop: 16, display: "inline-block" }}>{lvl.label}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, justifyContent: "center" }}>
          {[
            ["TF-IDF Cosine", pct(currentMatch.cosine_similarity), "var(--accent)"],
            ["BERT Paraphrase", pct(currentMatch.paraphrase_score), "var(--accent-2)"],
            ["Overall Combined", pct(mainScore), "var(--accent-3)"]
          ].map(([label, val, color]) => (
            <div key={label} style={{ display: "flex", alignItems: "center", gap: 16, background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 16, padding: "12px 18px" }}>
              <div style={{ width: 56, height: 52, borderRadius: 12, background: color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800 }}>{val}%</div>
              <div style={{ fontSize: 15, color: "var(--text)", fontWeight: 700 }}>{label}</div>
            </div>
          ))}
        </div>
      </div>

      {currentMatch.summary && (
        <div style={{ display: "flex", gap: 14, background: "rgba(13,148,136,0.06)", border: "1px solid rgba(13,148,136,0.15)", borderRadius: 16, padding: "18px 22px", marginBottom: 40, color: "var(--text-muted)", fontSize: 15, lineHeight: 1.7, borderLeft: "4px solid var(--accent)" }}>
          <span style={{ color: "var(--accent)", fontSize: 20 }}>✦</span> {currentMatch.summary}
        </div>
      )}

      {currentMatch.plagiarized_sentences?.length > 0 ? (
        <div>
          <h3 style={{ fontSize: 20, fontWeight: 800, marginBottom: 22, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", color: "var(--text)" }}>
            Sentence-Level Analysis
            <span style={{ background: lvl.bg, color: lvl.color, border: `1px solid ${lvl.color}33`, fontSize: 12, padding: "2px 12px", borderRadius: 20 }}>{currentMatch.flagged_count} flagged segments</span>
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {currentMatch.plagiarized_sentences.map((item, i) => {
              const sl = LEVEL(item.similarity);
              const isDirect = Boolean(item.is_direct || item.match_type === "direct");
              const isPara = Boolean(item.is_paraphrase && !isDirect);
              return (
                <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 18, overflow: "hidden", background: "var(--bg)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "12px 20px", background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>SEGMENT #{i + 1}</span>
                    <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 6, background: sl.bg, color: sl.color, border: `1px solid ${sl.color}22` }}>{pct(item.similarity)}% MATCH</span>
                    {isDirect && <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 6, background: "rgba(239,68,68,0.14)", color: "var(--danger)", border: "1px solid rgba(239,68,68,0.3)" }}>⛔ DIRECT COPY</span>}
                    {isPara && <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 6, background: "rgba(219,39,119,0.1)", color: "var(--accent-2)", border: "1px solid rgba(219,39,119,0.2)" }}>⚠ PARAPHRASE</span>}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
                    <div style={{ padding: 20, borderRight: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: "var(--text-dim)", marginBottom: 10 }}>SUBMITTED SOURCE</div>
                      <p style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.6, fontWeight: 500 }}>{item.submitted_sentence}</p>
                    </div>
                    <div style={{ padding: 20 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: "var(--text-dim)", marginBottom: 10 }}>REFERENCE SOURCE ({currentMatch.title})</div>
                      <p style={{ fontSize: 14, color: "var(--text-muted)", lineHeight: 1.6 }}>{item.reference_sentence}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 12, background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.2)", color: "var(--success)", padding: "24px", borderRadius: 16, fontSize: 15, fontWeight: 600 }}>
          <span style={{ fontSize: 20 }}>✓</span> No significantly similar segments detected in this reference document.
        </div>
      )}
    </div>
  );
}
