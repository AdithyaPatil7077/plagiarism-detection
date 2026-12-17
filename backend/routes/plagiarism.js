const router = require("express").Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const fetch = require("node-fetch");
const FormData = require("form-data");
const ScanRecord = require("../models/ScanRecord");

const ALLOWED_MIME = new Set([
  "application/pdf", "text/plain", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, path.join(__dirname, "../uploads")),
  filename: (_, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`),
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_MIME.has(file.mimetype) || [".pdf", ".txt", ".doc", ".docx"].includes(ext))
      return cb(null, true);
    cb(new Error("Only PDF, TXT, DOC, DOCX allowed"));
  },
}).fields([{ name: "submitted", maxCount: 1 }, { name: "reference", maxCount: 1 }]);

function appendInput(form, fieldName, fileObj, rawText, fallbackName) {
  if (fileObj) {
    form.append(fieldName, fs.createReadStream(fileObj.path), fileObj.originalname);
  } else {
    form.append(fieldName, Buffer.from(rawText, "utf8"), {
      filename: fallbackName,
      contentType: "text/plain",
    });
  }
}

router.get("/library-count", async (_, res) => {
  try {
    const mongoose = require("mongoose");
    const count = await mongoose.connection.db.collection("librarydocuments").countDocuments();
    res.json({ count });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

router.post("/check", (req, res) => {
  upload(req, res, async (err) => {
    if (err) return res.status(400).json({ message: err.message });

    const subFile = req.files?.submitted?.[0];
    const refFile = req.files?.reference?.[0];
    const subText = typeof req.body?.submitted_text === "string" ? req.body.submitted_text.trim() : "";
    const refText = typeof req.body?.reference_text === "string" ? req.body.reference_text.trim() : "";
    const scanMode = req.body?.mode || ((refFile || refText) ? "1v1" : "library");

    if (!subFile && !subText) {
      return res.status(400).json({ message: "Submitted file or text required" });
    }
    if (scanMode === "1v1" && !refFile && !refText) {
      return res.status(400).json({ message: "Reference file or text required for 1v1 comparison" });
    }

    const subLabel = subFile?.originalname || "Pasted Text.txt";
    const refLabel = refFile?.originalname || "Reference Text.txt";

    try {
      let result;
      const ML_URL = process.env.ML_SERVICE_URL || "http://localhost:8000";

      if (refFile || refText) {
        // ── 1v1 Comparison ──────────────────────────────────────────────
        const form = new FormData();
        appendInput(form, "submitted", subFile, subText, subLabel);
        appendInput(form, "reference", refFile, refText, refLabel);

        const mlRes = await fetch(`${ML_URL}/analyze`,
          { method: "POST", body: form, headers: form.getHeaders() });

        if (!mlRes.ok) throw new Error(`ML service error: ${await mlRes.text()}`);
        const data = await mlRes.json();

        result = {
          matches: [{
            title: refLabel,
            overall_score: data.overall_score ?? data.cosine_similarity,
            cosine_similarity: data.cosine_similarity,
            tfidf_score: data.tfidf_score,
            paraphrase_score: data.paraphrase_score,
            flagged_count: data.plagiarized_sentences?.length ?? 0,
            plagiarized_sentences: data.plagiarized_sentences,
            summary: data.summary,
          }],
          total_library_size: 1,
          stats: data.stats,
        };
      } else {
        // ── Library Scan ────────────────────────────────────────────────
        const mongoose = require("mongoose");
        const db = mongoose.connection.db;
        const libraryDocs = await db.collection("librarydocuments")
          .find({}, { projection: { title: 1, text: 1, sentences: 1, embeddings: 1 } })
          .toArray();

        if (libraryDocs.length === 0) {
          return res.json({
            matches: [],
            total_library_size: 0,
            coverage: {
              available_documents: 0,
              compared_documents: 0,
              skipped_documents: 0,
              skipped_reasons: [],
              scope: "internal_library",
              note: "Results are limited to documents currently available in the internal PlagScan reference library (external internet sources are not scanned).",
            },
            summary: "Library is empty. Upload documents in the Library tab or switch to 1v1 Compare."
          });
        }

        // Send docs in chunks of 3 (capped at 100 sentences) to keep requests fast
        const CHUNK_SIZE = 3;
        let allMatches = [];
        let comparedCount = 0;
        let skippedReasons = [];

        for (let i = 0; i < libraryDocs.length; i += CHUNK_SIZE) {
          const chunk = libraryDocs.slice(i, i + CHUNK_SIZE);
          const chunkForm = new FormData();
          appendInput(chunkForm, "submitted", subFile, subText, subLabel);
          chunkForm.append("library_docs", JSON.stringify(
            chunk.map(d => ({
              _id: d._id.toString(),
              title: d.title || "Untitled",
              text: d.text || "",
              sentences: Array.isArray(d.sentences) ? d.sentences.slice(0, 100) : undefined,
              embeddings: Array.isArray(d.embeddings) ? d.embeddings.slice(0, 100) : undefined,
            }))
          ));

          const mlRes = await fetch(`${ML_URL}/analyze-library`,
            { method: "POST", body: chunkForm, headers: chunkForm.getHeaders() });

          if (!mlRes.ok) throw new Error(`ML service error: ${await mlRes.text()}`);
          const chunkResult = await mlRes.json();
          allMatches = allMatches.concat(chunkResult.matches || []);
          if (chunkResult.coverage) {
            comparedCount += chunkResult.coverage.compared_documents || 0;
            if (Array.isArray(chunkResult.coverage.skipped_reasons)) {
              skippedReasons = skippedReasons.concat(chunkResult.coverage.skipped_reasons);
            }
          } else {
            comparedCount += chunk.length;
          }
        }

        allMatches.sort((a, b) => (b.overall_score ?? b.cosine_similarity) - (a.overall_score ?? a.cosine_similarity));

        const top = allMatches[0];
        const topPct = top ? ((top.overall_score ?? top.cosine_similarity) * 100).toFixed(0) : 0;
        const coverage = {
          available_documents: libraryDocs.length,
          compared_documents: comparedCount,
          skipped_documents: skippedReasons.length,
          skipped_reasons: skippedReasons,
          scope: "internal_library",
          note: "Results are limited to documents currently available in the internal PlagScan reference library (external internet sources are not scanned).",
        };

        result = {
          matches: allMatches.slice(0, 10),
          total_library_size: libraryDocs.length,
          coverage,
          summary: allMatches.length > 0
            ? `Checked against ${comparedCount} of ${libraryDocs.length} available library documents. Top match: ${topPct}%`
            : `Checked against ${comparedCount} of ${libraryDocs.length} available library documents. No matches found.`
        };
      }

      // ── Save to DB ────────────────────────────────────────────────────
      const topMatch = result.matches[0];
      const record = await ScanRecord.create({
        user: req.user.id,
        submitted_file: subLabel,
        scan_type: refFile || refText ? "1v1" : "library",
        reference_file: topMatch?.title || "Library Scan",
        overall_score: topMatch?.overall_score ?? topMatch?.cosine_similarity ?? 0,
        cosine_similarity: topMatch?.cosine_similarity || 0,
        coverage: result.coverage || undefined,
        matches: result.matches.map(m => ({
          docId: m.id || undefined,
          title: m.title,
          overall_score: m.overall_score ?? m.cosine_similarity,
          cosine_similarity: m.cosine_similarity,
          tfidf_score: m.tfidf_score,
          paraphrase_score: m.paraphrase_score,
          flagged_count: m.flagged_count,
          plagiarized_sentences: (m.plagiarized_sentences || []).slice(0, 15),
          summary: m.summary,
        })),
        total_library_size: result.total_library_size || 1,
      });

      res.json({ ...result, recordId: record._id });

    } catch (e) {
      console.error("PLAGIARISM CHECK ERROR:", e);
      res.status(500).json({ message: e.message });
    } finally {
      [subFile?.path, refFile?.path].forEach(p => {
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      });
    }
  });
});

router.get("/cross-language-status", async (_, res) => {
  try {
    const ML_URL = process.env.ML_SERVICE_URL || "http://localhost:8000";
    const mlRes = await fetch(`${ML_URL}/cross-language/status`);
    const data = await mlRes.json();
    res.json(data);
  } catch (e) {
    res.status(503).json({ available: false, error: e.message });
  }
});

router.post("/cross-language-check", (req, res) => {
  upload(req, res, async (err) => {
    if (err) return res.status(400).json({ message: err.message });

    const subFile = req.files?.submitted?.[0];
    const refFile = req.files?.reference?.[0];
    const subText = typeof req.body?.submitted_text === "string" ? req.body.submitted_text.trim() : "";
    const refText = typeof req.body?.reference_text === "string" ? req.body.reference_text.trim() : "";

    if (!subFile && !subText) {
      return res.status(400).json({ message: "Submitted file or text required" });
    }

    const subLabel = subFile?.originalname || "Pasted Text.txt";
    const refLabel = refFile?.originalname || "Reference Text.txt";
    const ML_URL = process.env.ML_SERVICE_URL || "http://localhost:8000";

    try {
      let result;
      if (refFile || refText) {
        const form = new FormData();
        appendInput(form, "submitted", subFile, subText, subLabel);
        appendInput(form, "reference", refFile, refText, refLabel);
        const mlRes = await fetch(`${ML_URL}/analyze-cross-language`, {
          method: "POST",
          body: form,
          headers: form.getHeaders(),
        });
        const data = await mlRes.json();
        if (!mlRes.ok) return res.status(mlRes.status).json({ message: data.error || "Cross-language analysis failed", ...data });
        result = data;
      } else {
        const mongoose = require("mongoose");
        const db = mongoose.connection.db;
        const libraryDocs = await db.collection("librarydocuments")
          .find({}, { projection: { title: 1, text: 1 } })
          .toArray();

        if (libraryDocs.length === 0) {
          return res.json({
            model_available: true,
            submitted_language: null,
            matches: [],
            total_library_size: 0,
            coverage: {
              available_documents: 0,
              compared_documents: 0,
              skipped_documents: 0,
              skipped_reasons: [],
              scope: "internal_library",
              note: "Results are limited to documents currently available in the internal PlagScan reference library (external internet sources are not scanned).",
            },
            summary: "Library is empty. Upload English or Hindi reference documents in the Library tab or provide a Reference Document.",
          });
        }

        const CHUNK_SIZE = 5;
        let allMatches = [];
        let comparedCount = 0;
        let skippedReasons = [];
        let submittedLanguage = null;
        let modelName = null;

        for (let i = 0; i < libraryDocs.length; i += CHUNK_SIZE) {
          const chunk = libraryDocs.slice(i, i + CHUNK_SIZE);
          const form = new FormData();
          appendInput(form, "submitted", subFile, subText, subLabel);
          form.append("library_docs", JSON.stringify(
            chunk.map(d => ({
              _id: d._id.toString(),
              title: d.title || "Untitled",
              text: d.text || "",
            }))
          ));

          const mlRes = await fetch(`${ML_URL}/analyze-cross-language`, {
            method: "POST",
            body: form,
            headers: form.getHeaders(),
          });
          const chunkData = await mlRes.json();
          if (!mlRes.ok) {
            return res.status(mlRes.status).json({ message: chunkData.error || "Cross-language analysis failed", ...chunkData });
          }
          submittedLanguage = submittedLanguage || chunkData.submitted_language;
          modelName = modelName || chunkData.model;
          allMatches = allMatches.concat(chunkData.matches || []);
          if (chunkData.coverage) {
            comparedCount += chunkData.coverage.compared_documents || 0;
            if (Array.isArray(chunkData.coverage.skipped_reasons)) {
              skippedReasons = skippedReasons.concat(chunkData.coverage.skipped_reasons);
            }
          }
        }

        allMatches.sort((a, b) => (b.cross_language_similarity || 0) - (a.cross_language_similarity || 0));
        const top = allMatches[0];
        const coverage = {
          available_documents: libraryDocs.length,
          compared_documents: comparedCount,
          skipped_documents: skippedReasons.length,
          skipped_reasons: skippedReasons,
          scope: "internal_library",
          note: "Results are limited to documents currently available in the internal PlagScan reference library (external internet sources are not scanned).",
        };

        result = {
          model_available: true,
          model: modelName,
          submitted_language: submittedLanguage,
          matches: allMatches.slice(0, 10),
          total_library_size: libraryDocs.length,
          coverage,
          summary: top
            ? `Checked ${submittedLanguage?.label || "submitted"} text against ${comparedCount} of ${libraryDocs.length} library documents. Top cross-language similarity: ${(top.cross_language_similarity * 100).toFixed(0)}%.`
            : `Checked against ${comparedCount} of ${libraryDocs.length} available library documents.`,
        };
      }

      const topMatch = result.matches?.[0];
      const record = await ScanRecord.create({
        user: req.user.id,
        submitted_file: subLabel,
        scan_type: "cross_language",
        reference_file: topMatch?.title || "Cross-Language Library Scan",
        overall_score: topMatch?.cross_language_similarity || 0,
        cosine_similarity: topMatch?.cross_language_similarity || 0,
        coverage: result.coverage || undefined,
        matches: (result.matches || []).map(m => ({
          docId: m.id && m.id !== "1v1-cross-lang" ? m.id : undefined,
          title: m.title,
          overall_score: m.cross_language_similarity,
          cosine_similarity: m.cross_language_similarity,
          paraphrase_score: m.cross_language_similarity,
          flagged_count: m.flagged_count,
          plagiarized_sentences: (m.matched_sentences || []).slice(0, 15).map(s => ({
            submitted_sentence: s.submitted_sentence,
            reference_sentence: s.reference_sentence,
            similarity: s.similarity,
            is_paraphrase: s.is_cross_lingual_match,
            match_type: s.is_cross_lingual_match ? "cross_language" : "similar",
          })),
          summary: m.summary,
        })),
        total_library_size: result.total_library_size || 1,
      });

      res.json({ ...result, recordId: record._id });
    } catch (e) {
      console.error("CROSS-LANGUAGE CHECK ERROR:", e);
      res.status(500).json({ message: e.message });
    } finally {
      [subFile?.path, refFile?.path].forEach(p => {
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      });
    }
  });
});

router.get("/history", async (req, res) => {
  try {
    const records = await ScanRecord.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("-plagiarized_sentences");
    res.json({ records });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

router.get("/history/:id", async (req, res) => {
  try {
    const record = await ScanRecord.findOne({ _id: req.params.id, user: req.user.id });
    if (!record) return res.status(404).json({ message: "Not found" });
    res.json({ record });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

module.exports = router;