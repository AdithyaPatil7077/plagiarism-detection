import { useState, useRef, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { api } from "../utils/api";
import ResultPanel from "../components/ResultPanel";
import CrossLanguagePanel from "../components/CrossLanguagePanel";

function InputSlot({ title, inputMode, setInputMode, file, setFile, text, setText, inputRef, onPickFile }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 0.8 }}>{title}</span>
        <div style={{ display: "flex", background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, padding: 3, gap: 3 }}>
          {[["file", "File"], ["text", "Paste Text"]].map(([m, label]) => (
            <button key={m} type="button" onClick={() => setInputMode(m)}
              style={{
                padding: "4px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600,
                background: inputMode === m ? "var(--surface)" : "transparent",
                color: inputMode === m ? "var(--accent)" : "var(--text-muted)",
                boxShadow: inputMode === m ? "var(--shadow-sm)" : "none"
              }}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {inputMode === "file" ? (
        <div onClick={() => inputRef.current.click()}
          style={{
            border: `2px dashed ${file ? "var(--accent)" : "var(--border-bright)"}`, borderRadius: 16, padding: "40px 28px", cursor: "pointer",
            background: "var(--surface)", minHeight: 190, display: "flex", alignItems: "center", justifyContent: "center",
            transition: "all 0.3s", boxShadow: file ? "var(--glow)" : "none"
          }}>
          <input ref={inputRef} type="file" accept=".pdf,.txt,.doc,.docx"
            onChange={e => e.target.files[0] && onPickFile(e.target.files[0], setFile)} hidden />
          {file ? (
            <div style={{ display: "flex", alignItems: "center", gap: 16, width: "100%" }}>
              <span style={{ fontSize: 34, background: "var(--bg)", width: 56, height: 56, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 12 }}>
                {file.name.endsWith(".pdf") ? "📄" : "📝"}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, color: "var(--text)", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 500 }}>{(file.size / 1024).toFixed(1)} KB</div>
              </div>
              <button type="button" onClick={e => { e.stopPropagation(); setFile(null); }}
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--danger)", width: 32, height: 32, borderRadius: 8, fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
            </div>
          ) : (
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 30, color: "var(--accent)", marginBottom: 12, opacity: 0.85 }}>📤</div>
              <div style={{ fontSize: 15, color: "var(--text)", fontWeight: 600, marginBottom: 6 }}>Click to upload document</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>PDF, TXT, DOC, or DOCX • Max 10MB</div>
            </div>
          )}
        </div>
      ) : (
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Paste text here (sentences, paragraphs, resume bullets, or paper excerpts)..."
          rows={8}
          style={{ minHeight: 190, resize: "vertical", background: "var(--surface)", borderRadius: 16, padding: 16, lineHeight: 1.6 }}
        />
      )}
    </div>
  );
}

export default function ScanPage() {
  const { token } = useAuth();
  const [scanMode, setScanMode] = useState("library"); // "library" | "1v1" | "cross_language"
  const [subType, setSubType] = useState("file");
  const [refType, setRefType] = useState("file");
  const [submitted, setSubmitted] = useState(null);
  const [reference, setReference] = useState(null);
  const [submittedText, setSubmittedText] = useState("");
  const [referenceText, setReferenceText] = useState("");
  const [crossRefOptional, setCrossRefOptional] = useState(false);
  const [libraryCount, setLibraryCount] = useState(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState(null);
  const [resultMode, setResultMode] = useState("library");
  const [error, setError] = useState("");
  const subRef = useRef();
  const refRef = useRef();

  const refreshLibraryCount = () => {
    api.get("/plagiarism/library-count", token)
      .then(d => setLibraryCount(d.count ?? 0))
      .catch(() => {});
  };

  useEffect(() => {
    refreshLibraryCount();
  }, [token]);

  const validate = (file) => {
    if (!file || !file.name.match(/\.(txt|pdf|doc|docx)$/i)) return "Only PDF, TXT, DOC, DOCX allowed";
    if (file.size > 10 * 1024 * 1024) return "File too large (max 10MB)";
    return null;
  };

  const pickFile = (file, setter) => {
    const err = validate(file);
    if (err) { setError(err); return; }
    setError(""); setter(file);
  };

  const hasSub = subType === "file" ? Boolean(submitted) : Boolean(submittedText.trim());
  const hasRef = refType === "file" ? Boolean(reference) : Boolean(referenceText.trim());
  const needsRef = scanMode === "1v1" || (scanMode === "cross_language" && crossRefOptional);
  const canRun = hasSub && (!needsRef || hasRef);

  const steps = scanMode === "1v1"
    ? ["Preparing documents...", "Extracting text...", "Computing TF-IDF similarity...", "Running BERT paraphrase model...", "Generating comparison report..."]
    : scanMode === "cross_language"
      ? ["Preparing multilingual input...", "Detecting English / Hindi script...", "Encoding multilingual embeddings...", "Comparing cross-language sentences...", "Building cross-language report..."]
      : ["Uploading to server...", "Extracting text...", "Fetching library repository...", "Matching precomputed embeddings...", "Generating Top 10 report..."];

  const runScan = async () => {
    if (!hasSub) { setError("Please upload a document or paste text to analyze"); return; }
    if (needsRef && !hasRef) { setError("Please provide a reference document or text"); return; }

    setLoading(true); setResult(null); setError("");
    let step = 0;
    const iv = setInterval(() => { if (step < steps.length) setProgress(steps[step++]); }, 900);
    try {
      const fd = new FormData();
      fd.append("mode", scanMode);
      if (subType === "file") fd.append("submitted", submitted);
      else fd.append("submitted_text", submittedText);

      if (scanMode === "1v1" || (scanMode === "cross_language" && crossRefOptional)) {
        if (refType === "file") fd.append("reference", reference);
        else fd.append("reference_text", referenceText);
      }

      const endpoint = scanMode === "cross_language"
        ? "/plagiarism/cross-language-check"
        : "/plagiarism/check";

      const data = await api.upload(endpoint, fd, token);
      setResultMode(scanMode);
      setResult(data);
      refreshLibraryCount();
    } catch (err) {
      setError(err.message || "Scan failed.");
    } finally { clearInterval(iv); setLoading(false); setProgress(""); }
  };

  const submittedLabel = subType === "file" ? submitted?.name : "Pasted Text";

  const MODE_INFO = {
    library: {
      title: "Library Scan",
      desc: "Check your document or pasted text against the repository using TF-IDF + BERT semantic similarity.",
      btn: "Start Deep Scan",
    },
    "1v1": {
      title: "1v1 Compare",
      desc: "Directly compare two documents or text snippets side-by-side — works even when the library is empty.",
      btn: "Start Deep Scan",
    },
    cross_language: {
      title: "Cross-Language Scan",
      desc: "Detect semantic overlap across English and Hindi documents using multilingual embeddings.",
      btn: "Run Cross-Language Scan",
    },
  };

  const info = MODE_INFO[scanMode];

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "56px 32px 120px" }}>
      <div style={{ textAlign: "center", marginBottom: 36 }}>
        <h1 style={{ fontSize: 46, fontWeight: 800, letterSpacing: -2, marginBottom: 14, background: "linear-gradient(135deg, var(--accent) 0%, var(--accent-3) 100%)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
          {info.title}
        </h1>
        <p style={{ color: "var(--text-muted)", fontSize: 17, maxWidth: 640, margin: "0 auto 24px" }}>
          {info.desc}
        </p>

        <div style={{ display: "inline-flex", flexWrap: "wrap", justifyContent: "center", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 4, gap: 4, boxShadow: "var(--shadow-sm)" }}>
          {[
            ["library", `Library Scan${libraryCount !== null ? ` (${libraryCount})` : ""}`],
            ["1v1", "1v1 Compare"],
            ["cross_language", "Cross-Language Scan"],
          ].map(([mode, label]) => (
            <button key={mode} type="button" onClick={() => { setScanMode(mode); setError(""); setResult(null); refreshLibraryCount(); }}
              style={{
                padding: "10px 18px", borderRadius: 9, fontSize: 14, fontWeight: 700,
                background: scanMode === mode ? "var(--accent)" : "transparent",
                color: scanMode === mode ? "#fff" : "var(--text-muted)",
              }}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {(scanMode === "library" || (scanMode === "cross_language" && !crossRefOptional)) && libraryCount === 0 && (
        <div style={{ maxWidth: 680, margin: "0 auto 28px", background: "rgba(245, 158, 11, 0.08)", border: "1px solid rgba(245, 158, 11, 0.35)", color: "var(--warning)", padding: "14px 18px", borderRadius: 12, fontSize: 13, fontWeight: 600, textAlign: "center" }}>
          The reference library currently has 0 documents. Upload files or click <strong>Load Sample Docs</strong> in the Admin Library tab, or switch to <strong>1v1 Compare</strong> above.
        </div>
      )}

      {scanMode === "cross_language" && (
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 24 }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "var(--text-muted)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={crossRefOptional}
              onChange={e => { setCrossRefOptional(e.target.checked); setResult(null); setError(""); }}
              style={{ width: 16, height: 16 }}
            />
            Compare directly with a specific Reference Document (instead of scanning the entire Library)
          </label>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: needsRef ? "repeat(auto-fit, minmax(300px, 1fr))" : "minmax(300px, 640px)", justifyContent: "center", gap: 28, marginBottom: 36 }}>
        <InputSlot
          title="Submitted Document"
          inputMode={subType}
          setInputMode={setSubType}
          file={submitted}
          setFile={setSubmitted}
          text={submittedText}
          setText={setSubmittedText}
          inputRef={subRef}
          onPickFile={pickFile}
        />
        {needsRef && (
          <InputSlot
            title="Reference Document"
            inputMode={refType}
            setInputMode={setRefType}
            file={reference}
            setFile={setReference}
            text={referenceText}
            setText={setReferenceText}
            inputRef={refRef}
            onPickFile={pickFile}
          />
        )}
      </div>

      {error && <div style={{ maxWidth: 640, margin: "0 auto 24px", background: "rgba(239,68,68,0.1)", border: "1px solid var(--danger)", color: "var(--danger)", padding: "14px 20px", borderRadius: 12, fontSize: 14, fontWeight: 600 }}>{error}</div>}

      <div style={{ display: "flex", justifyContent: "center" }}>
        <button onClick={runScan} disabled={loading || !canRun}
          style={{ display: "flex", alignItems: "center", gap: 14, padding: "18px 56px", background: "var(--accent)", color: "#fff", borderRadius: 16, fontSize: 17, fontWeight: 700, boxShadow: "var(--glow)", minWidth: 280, justifyContent: "center", transition: "all 0.2s", opacity: !canRun ? 0.5 : 1 }}>
          {loading ? <><span className="spinner" style={{ width: 20, height: 20 }} />{progress || "Analyzing…"}</> : <>⬡ {info.btn}</>}
        </button>
      </div>

      {result && (
        <div style={{ marginTop: 56 }}>
          {resultMode === "cross_language" && <CrossLanguagePanel result={result} submitted={submittedLabel} />}
          {(resultMode === "library" || resultMode === "1v1") && <ResultPanel result={result} submitted={submittedLabel} />}
        </div>
      )}
    </div>
  );
}
