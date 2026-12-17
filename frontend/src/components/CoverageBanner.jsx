export default function CoverageBanner({ coverage }) {
  if (!coverage) return null;

  const available = coverage.available_documents ?? 0;
  const compared = coverage.compared_documents ?? 0;
  const skipped = coverage.skipped_documents ?? 0;
  const reasons = coverage.skipped_reasons || [];

  return (
    <div style={{
      background: "var(--bg)",
      border: "1px solid var(--border)",
      borderRadius: 14,
      padding: "16px 20px",
      marginBottom: 28,
      display: "flex",
      flexDirection: "column",
      gap: 8,
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, fontWeight: 700, color: "var(--text)" }}>
          <span style={{ color: "var(--accent)", fontSize: 16 }}>📚</span>
          <span>
            Library Coverage: Compared against <strong>{compared}</strong> of <strong>{available}</strong> available library document{available === 1 ? "" : "s"}.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 20, background: "var(--accent-light)", color: "var(--accent)" }}>
            {compared} Compared
          </span>
          {skipped > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 20, background: "rgba(245,158,11,0.12)", color: "var(--warning)" }}>
              {skipped} Skipped
            </span>
          )}
        </div>
      </div>

      {skipped > 0 && reasons.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--warning)", lineHeight: 1.5 }}>
          Skipped document{skipped === 1 ? "" : "s"}:{" "}
          {reasons.slice(0, 3).map((r, idx) => (
            <span key={idx}>
              {idx > 0 ? "; " : ""}
              <strong>{r.title}</strong> ({r.reason})
            </span>
          ))}
          {reasons.length > 3 ? ` (+${reasons.length - 3} more)` : ""}
        </div>
      )}

      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
        {coverage.note || "Results are limited to documents currently available in the internal PlagScan library (external internet sources are not scanned)."}
      </div>
    </div>
  );
}
