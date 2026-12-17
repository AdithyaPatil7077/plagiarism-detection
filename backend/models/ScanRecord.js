const mongoose = require("mongoose");

const flaggedSchema = new mongoose.Schema({
  submitted_sentence: String,
  reference_sentence: String,
  similarity: Number,
  word_overlap: Number,
  is_direct: Boolean,
  is_paraphrase: Boolean,
  match_type: String,
}, { _id: false });

const matchSchema = new mongoose.Schema({
  docId:              { type: mongoose.Schema.Types.ObjectId, ref: "LibraryDocument" },
  title:              { type: String },
  overall_score:      { type: Number },
  cosine_similarity:  { type: Number },
  tfidf_score:        { type: Number },
  paraphrase_score:   { type: Number },
  flagged_count:      { type: Number },
  plagiarized_sentences: [flaggedSchema],
  summary:            { type: String },
}, { _id: false });

const scanSchema = new mongoose.Schema({
  user:               { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  submitted_file:     { type: String, required: true },
  scan_type:          { type: String, default: "standard" },
  matches:            [matchSchema],
  total_library_size: { type: Number },
  coverage: {
    available_documents: { type: Number },
    compared_documents:  { type: Number },
    skipped_documents:   { type: Number },
    skipped_reasons:     [{ _id: false, id: String, title: String, reason: String }],
    scope:               { type: String },
    note:                { type: String },
  },
  // Backward compatibility
  reference_file:     { type: String },
  overall_score:      { type: Number },
  cosine_similarity:  { type: Number },
}, { timestamps: true });

module.exports = mongoose.model("ScanRecord", scanSchema);