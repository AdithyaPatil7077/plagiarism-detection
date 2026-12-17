import { useState } from "react";
import CoverageBanner from "./CoverageBanner";

const pct = (v) => Math.round((v ?? 0) * 100);
const LEVEL = (s) => s >= 0.75
  ? { label: "HIGH CROSS-LANGUAGE SIMILARITY", color: "var(--danger)", bg: "rgba(239, 68, 68, 0.1)" }
  : s >= 0.45
    ? { label: "MODERATE CROSS-LANGUAGE SIMILARITY", color: "var(--warning)", bg: "rgba(245, 158, 11, 0.1)" }
    : { label: "LOW CROSS-LANGUAGE SIMILARITY", color: "var(--success)", bg: "rgba(16, 185, 129, 0.1)" };

export default function CrossLanguagePanel({ result, submitted }) {
  const matches = result.matches || [];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const currentMatch = matches[selectedIdx] || matches[0];

  if (result.model_available === false) {
    return (
      <div style={{ padding: 36, background: "var(--surface)", border: "1px solid var(--danger)", borderRadius: 20 }}>
        <h3 style={{ fontSize: 20, fontWeight: 800, color: "var(--danger)", marginBottom: 10 }}>
          Multilingual Model Unavailable
        </h3>
        <p style={{ color: "var(--text-muted)", fontSize: 14, marginBottom: 12 }}>
          {result.error || "Cross-language detection requires the multilingual Sentence-BERT model."}
        </p>
        {result.install_instructions && (
          <code className="mono" style={{ display: "block", padding: 12, borderRadius: 10, background: "var(--bg)", border: "1px solid var(--border)", fontSize: 12 }}>
            {result.install_instructions}
          </code>
        )}
      </div>
    );
  }

  if (!currentMatch) {
    return (
      <div style={{ padding: 40, textAlign: "center", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, color: "var(--text-muted)" }}>
        <CoverageBanner coverage={result.coverage} />
        <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text)", marginBottom: 8 }}>
          {result.total_library_size === 0 ? "Reference Library Is Empty" : "No Cross-Language Matches Found"}
        </div>
        <p style={{ fontSize: 14 }}>
          {result.summary || "Upload English or Hindi reference documents in the Library tab or provide a reference document."}
        </p>
      </div>
    );
  }

  const score = currentMatch.cross_language_similarity ?? 0;
  const lvl = LEVEL(score);
  const subLang = result.submitted_language?.label || "Unknown";
  const refLang = currentMatch.reference_language?.label || "Unknown";

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ submitted, generatedAt: new Date().toISOString(), ...result }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `plagscan-cross-language-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 24, padding: 44, boxShadow: "var(--shadow)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
        <div>
          <h2 style={{ fontSize: 28, fontWeight: 800, marginBottom: 8, color: "var(--text)", letterSpacing: -1 }}>
            Cross-Language Analysis Results
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: 14 }}>
            Submitted: <strong>{submitted}</strong> ({subLang}) • Model: <span className="mono">{result.model || "paraphrase-multilingual-MiniLM-L12-v2"}</span>
          </p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" onClick={exportJson} className="btn-secondary" style={{ fontSize: 13 }}>Export JSON</button>
          <button type="button" onClick={() => window.print()} className="btn-secondary" style={{ fontSize: 13 }}>Print / Save PDF</button>
        </div>
      </div>

      <CoverageBanner coverage={result.coverage} />

      {matches.length > 1 && (
        <div style={{ display: "flex", gap: 10, marginBottom: 32, overflowX: "auto", paddingBottom: 10 }}>
          {matches.map((m, i) => (
            <button key={i} type="button" onClick={() => setSelectedIdx(i)}
              style={{
                padding: "12px 18px", borderRadius: 12, flexShrink: 0, border: "1px solid var(--border)",
                background: selectedIdx === i ? "var(--bg)" : "transparent",
                color: selectedIdx === i ? "var(--accent)" : "var(--text-dim)",
                fontWeight: 700, textAlign: "left"
              }}>
              <div style={{ fontSize: 10, textTransform: "uppercase", opacity: 0.7 }}>
                Match #{i + 1} • {m.reference_language?.label || "Unknown"}
              </div>
              <div style={{ fontSize: 13 }}>
                {pct(m.cross_language_similarity)}% - {m.title.slice(0, 22)}{m.title.length > 22 ? "..." : ""}
              </div>
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 24, marginBottom: 36 }}>
        <div style={{ textAlign: "center", padding: 28, background: "var(--bg)", borderRadius: 20, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 800, marginBottom: 8, textTransform: "uppercase" }}>
            Cross-Language Similarity VS {currentMatch.title}
          </div>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 64, fontWeight: 800, color: lvl.color, lineHeight: 1 }}>
            {pct(score)}%
          </div>
          <div style={{ padding: "6px 16px", background: lvl.bg, color: lvl.color, borderRadius: 8, fontSize: 12, fontWeight: 700, letterSpacing: 0.8, marginTop: 16, display: "inline-block" }}>
            {lvl.label}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14, justifyContent: "center" }}>
          <div style={{ background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 16, padding: "14px 18px" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: 4 }}>Detected Languages</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>
              Submitted: <span style={{ color: "var(--accent)" }}>{subLang}</span> vs Reference: <span style={{ color: "var(--accent-3)" }}>{refLang}</span>
            </div>
          </div>
          <div style={{ background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 16, padding: "14px 18px" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: 4 }}>Comparison Mode</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-muted)" }}>
              {currentMatch.is_cross_language_pair
                ? "Cross-language direct multilingual embeddings (no translation needed)"
                : "Same-language multilingual embeddings comparison"}
            </div>
          </div>
        </div>
      </div>

      {currentMatch.summary && (
        <div style={{ display: "flex", gap: 14, background: "rgba(13,148,136,0.06)", border: "1px solid rgba(13,148,136,0.15)", borderRadius: 16, padding: "18px 22px", marginBottom: 36, color: "var(--text-muted)", fontSize: 15, lineHeight: 1.7, borderLeft: "4px solid var(--accent)" }}>
          <span style={{ color: "var(--accent)", fontSize: 20 }}>✦</span> {currentMatch.summary}
        </div>
      )}

      {currentMatch.matched_sentences?.length > 0 ? (
        <div>
          <h3 style={{ fontSize: 20, fontWeight: 800, marginBottom: 20, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", color: "var(--text)" }}>
            Cross-Language Sentence Matches
            <span style={{ background: lvl.bg, color: lvl.color, border: `1px solid ${lvl.color}33`, fontSize: 12, padding: "2px 12px", borderRadius: 20 }}>
              {currentMatch.flagged_count} matched segments
            </span>
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {currentMatch.matched_sentences.map((item, i) => {
              const sl = LEVEL(item.similarity);
              return (
                <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 18, overflow: "hidden", background: "var(--bg)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "12px 20px", background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>SEGMENT #{i + 1}</span>
                    <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 6, background: sl.bg, color: sl.color, border: `1px solid ${sl.color}22` }}>
                      {pct(item.similarity)}% CROSS-LINGUAL MATCH
                    </span>
                    {item.is_cross_lingual_match && (
                      <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 6, background: "rgba(79,70,229,0.12)", color: "var(--accent-3)", border: "1px solid rgba(79,70,229,0.25)" }}>
                        🌐 {item.submitted_language} ↔ {item.reference_language}
                      </span>
                    )}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
                    <div style={{ padding: 20, borderRight: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: "var(--text-dim)", marginBottom: 10 }}>
                        SUBMITTED ({item.submitted_language})
                      </div>
                      <p style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.6, fontWeight: 500 }}>{item.submitted_sentence}</p>
                    </div>
                    <div style={{ padding: 20 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: "var(--text-dim)", marginBottom: 10 }}>
                        REFERENCE ({currentMatch.title} • {item.reference_language})
                      </div>
                      <p style={{ fontSize: 14, color: "var(--text-muted)", lineHeight: 1.6 }}>{item.reference_sentence}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 12, background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.2)", color: "var(--success)", padding: 24, borderRadius: 16, fontSize: 15, fontWeight: 600 }}>
          <span style={{ fontSize: 20 }}>✓</span> No cross-language semantic matches detected above threshold in this reference document.
        </div>
      )}
    </div>
  );
}
