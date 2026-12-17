const router = require("express").Router();
const User = require("../models/User");
const ScanRecord = require("../models/ScanRecord");
const LibraryDocument = require("../models/LibraryDocument");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const fetch = require("node-fetch");
const FormData = require("form-data");

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, path.join(__dirname, "../uploads")),
  filename: (_, file, cb) => cb(null, `LIB-${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`),
});
const upload = multer({ 
  storage, 
  limits: { fileSize: 10 * 1024 * 1024 } 
}).single("file");

router.get("/users", async (_, res) => {
  try {
    const users = await User.find().sort({ createdAt: -1 }).select("-password");
    res.json({ users });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

router.post("/users/:id/role", async (req, res) => {
  try {
    const { role } = req.body;
    if (!["user","admin"].includes(role)) return res.status(400).json({ message: "Invalid role" });
    const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true }).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ user });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

router.delete("/users/:id", async (req, res) => {
  try {
    await User.findByIdAndDelete(req.params.id);
    await ScanRecord.deleteMany({ user: req.params.id });
    res.json({ message: "Deleted" });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

const SAMPLE_LIBRARY_DOCS = [
  {
    title: "Introduction to Semantic Plagiarism Detection",
    fileType: ".txt",
    text: [
      "Plagiarism detection systems analyze submitted documents to identify unoriginal text and paraphrased ideas.",
      "Traditional lexical methods rely on TF-IDF vectorization and n-gram overlap to measure exact word matching.",
      "Modern natural language processing models use transformer embeddings such as Sentence-BERT to capture semantic meaning.",
      "Even when a writer replaces words with synonyms or restructures clauses, cosine similarity between sentence vectors remains high.",
      "Combining lexical TF-IDF scores with neural sentence embeddings provides both speed and strong paraphrase recall."
    ].join("\n")
  },
  {
    title: "Full-Stack Web Application Architecture Guide",
    fileType: ".txt",
    text: [
      "Modern web applications commonly separate concerns into a React frontend, a Node.js API gateway, and specialized backend microservices.",
      "Authentication is frequently implemented with JSON Web Tokens and salted password hashing using bcrypt.",
      "MongoDB stores semi-structured document collections such as user profiles, scan histories, and precomputed embedding vectors.",
      "Separating heavy machine learning inference into an independent Flask service prevents blocking the Node.js event loop during file uploads."
    ].join("\n")
  },
  {
    title: "Software Engineer Resume Sample — Web & AI",
    fileType: ".txt",
    text: [
      "Designed and deployed full-stack web applications using React, Express, Node.js, and MongoDB with JWT authentication.",
      "Built an NLP-based document similarity microservice in Python using Flask, scikit-learn, and Sentence-BERT transformers.",
      "Optimized batch vector comparison by precomputing sentence embeddings during document ingestion and caching results in MongoDB.",
      "Collaborated in agile sprints to deliver responsive UI components, RESTful APIs, and automated integration tests."
    ].join("\n")
  }
];

router.get("/stats", async (_, res) => {
  try {
    const [totalUsers, totalScans, highRisk, avgArr, totalLib] = await Promise.all([
      User.countDocuments(),
      ScanRecord.countDocuments(),
      ScanRecord.countDocuments({ $or: [{ overall_score: { $gte: 0.75 } }, { cosine_similarity: { $gte: 0.8 } }] }),
      ScanRecord.aggregate([{ $group: { _id: null, avg: { $avg: { $ifNull: ["$overall_score", "$cosine_similarity"] } } } }]),
      LibraryDocument.countDocuments()
    ]);
    res.json({ totalUsers, totalScans, highRisk, avgScore: avgArr[0]?.avg ?? 0, totalLib });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

// Library Management
router.get("/library", async (_, res) => {
  try {
    const documents = await LibraryDocument.find().sort({ createdAt: -1 }).select("-text -embeddings");
    res.json({ documents });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

router.post("/library/seed-samples", async (req, res) => {
  try {
    const ML_URL = process.env.ML_SERVICE_URL || "http://localhost:8000";
    let added = 0;

    for (const sample of SAMPLE_LIBRARY_DOCS) {
      const exists = await LibraryDocument.findOne({ title: sample.title });
      if (exists) continue;

      const preRes = await fetch(`${ML_URL}/preprocess`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: sample.text }),
      });

      if (!preRes.ok) throw new Error(`ML preprocess failed: ${await preRes.text()}`);
      const { sentences, embeddings } = await preRes.json();

      await LibraryDocument.create({
        title: sample.title,
        text: sample.text,
        sentences: sentences || [],
        embeddings: embeddings || [],
        fileType: sample.fileType,
        uploadedBy: req.user.id,
        filename: `sample-${Date.now()}.txt`,
      });
      added++;
    }

    res.json({ message: added > 0 ? `Added ${added} sample document(s)` : "Sample documents already loaded", added });
  } catch (e) {
    console.error("Seed samples error:", e);
    res.status(500).json({ message: e.message });
  }
});

router.post("/library/upload", (req, res) => {
  upload(req, res, async (err) => {
    if (err) return res.status(400).json({ message: err.message });
    if (!req.file) return res.status(400).json({ message: "File required" });

    try {
      // Create text extraction request
      const form = new FormData();
      form.append("file", fs.createReadStream(req.file.path), req.file.originalname);
      const preRes = await fetch(`${process.env.ML_SERVICE_URL || "http://localhost:8000"}/preprocess`, 
        { method: "POST", body: form, headers: form.getHeaders() });
      
      if (!preRes.ok) throw new Error("Pre-processing failed");
      const { text: extractedText, sentences, embeddings } = await preRes.json();
      const text = extractedText || (sentences || []).join(" ");

      const doc = await LibraryDocument.create({
        title: req.body.title || req.file.originalname,
        text: text || "[No text extracted]",
        sentences: sentences || [],
        embeddings: embeddings || [],
        fileType: path.extname(req.file.originalname),
        uploadedBy: req.user.id,
        filename: req.file.filename
      });

      res.json({ message: "Added to library", document: doc });
    } catch (e) {
      console.error("Library upload error:", e);
      res.status(500).json({ message: e.message });
    } finally {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    }
  });
});

router.delete("/library/:id", async (req, res) => {
  try {
    await LibraryDocument.findByIdAndDelete(req.params.id);
    res.json({ message: "Deleted from library" });
  } catch (e) { 
    console.error("Error deleting library document:", e);
    res.status(500).json({ message: e.message }); 
  }
});

module.exports = router;
