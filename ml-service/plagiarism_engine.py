import re
import io
import logging
from typing import List, Dict, Any, Tuple, Optional

import torch
import nltk
import PyPDF2
import docx
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity as sk_cosine
from sentence_transformers import SentenceTransformer, util

for pkg, path in (("punkt", "tokenizers/punkt"), ("punkt_tab", "tokenizers/punkt_tab")):
    try:
        nltk.data.find(path)
    except LookupError:
        try:
            nltk.download(pkg, quiet=True)
        except Exception:
            pass

from nltk.tokenize import sent_tokenize

logger = logging.getLogger(__name__)

print("Loading BERT model... please wait")
try:
    _model = SentenceTransformer("paraphrase-MiniLM-L6-v2", local_files_only=True)
except Exception:
    _model = SentenceTransformer("paraphrase-MiniLM-L6-v2")
print("BERT model loaded!")

# ── Text Extraction ───────────────────────────────────────────────────────────

def extract_text(file_bytes: bytes, filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower()
    if ext == "pdf":
        reader = PyPDF2.PdfReader(io.BytesIO(file_bytes))
        return "\n".join([page.extract_text() or "" for page in reader.pages])
    if ext in ("doc", "docx"):
        doc = docx.Document(io.BytesIO(file_bytes))
        return "\n".join([p.text for p in doc.paragraphs if p.text.strip()])
    return file_bytes.decode("utf-8", errors="replace")

# ── Preprocessing ─────────────────────────────────────────────────────────────

def clean_text(text: str) -> str:
    text = text.lower()
    text = re.sub(r"[^a-z0-9\s\.\!\?]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text

def _tokenize_line(line: str) -> List[str]:
    try:
        return sent_tokenize(line)
    except LookupError:
        return re.split(r"(?<=[.!?])\s+", line)


def split_sentences(text: str) -> List[str]:
    """Split text into meaningful sentences or bullet points (5+ words)."""
    segments: List[str] = []
    for raw_line in text.splitlines():
        line = re.sub(r"^\s*[•\-\*\u2022]+\s*", "", raw_line).strip()
        if not line:
            continue
        for s in _tokenize_line(line):
            cleaned = s.strip()
            if len(cleaned.split()) >= 5:
                segments.append(cleaned)
    return segments

# ── TF-IDF Cosine Similarity ──────────────────────────────────────────────────

def compute_tfidf_cosine(text_a: str, text_b: str) -> Tuple[float, float]:
    vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
    try:
        tfidf = vectorizer.fit_transform([clean_text(text_a), clean_text(text_b)])
    except ValueError:
        return 0.0, 0.0
    cos_sim = float(sk_cosine(tfidf[0], tfidf[1])[0][0])
    vocab = vectorizer.vocabulary_
    tokens_a = set(clean_text(text_a).split())
    tokens_b = set(clean_text(text_b).split())
    shared = tokens_a & tokens_b & set(vocab.keys())
    union = tokens_a | tokens_b
    tfidf_score = len(shared) / len(union) if union else 0.0
    return round(cos_sim, 4), round(tfidf_score, 4)

# ── BERT Sentence-Level Paraphrase Detection ──────────────────────────────────

def _resolve_embeddings(
    sentences: List[str],
    precomputed: Optional[Any],
) -> torch.Tensor:
    """Use valid precomputed embeddings when available, otherwise encode sentences."""
    if precomputed is not None:
        if isinstance(precomputed, torch.Tensor) and len(precomputed) >= len(sentences):
            return precomputed[:len(sentences)]
        if isinstance(precomputed, list) and len(precomputed) >= len(sentences) and len(sentences) > 0:
            return torch.tensor(precomputed[:len(sentences)], dtype=torch.float32)
    return _model.encode(sentences, batch_size=32, convert_to_tensor=True)


def _word_overlap_ratio(text_a: str, text_b: str) -> float:
    words_a = set(re.findall(r"[a-z0-9]+", text_a.lower()))
    words_b = set(re.findall(r"[a-z0-9]+", text_b.lower()))
    if not words_a or not words_b:
        return 0.0
    return len(words_a & words_b) / len(words_a | words_b)


def detect_similar_sentences(
    sents_submitted: List[str],
    sents_reference: List[str],
    similarity_threshold: float = 0.45,
    paraphrase_threshold: float = 0.72,
    direct_threshold: float = 0.90,
    direct_word_overlap: float = 0.75,
    emb_sub: Optional[Any] = None,
    emb_ref: Optional[Any] = None,
) -> Tuple[List[Dict[str, Any]], float]:
    # Cap sentences to avoid slow processing
    sents_submitted = sents_submitted[:100]
    sents_reference = sents_reference[:100]

    if not sents_submitted or not sents_reference:
        return [], 0.0

    sub_tensor = _resolve_embeddings(sents_submitted, emb_sub)
    ref_tensor = _resolve_embeddings(sents_reference, emb_ref)
    sim_matrix = util.cos_sim(sub_tensor, ref_tensor).cpu().numpy()

    flagged = []
    top_scores = []

    for i, sub_sent in enumerate(sents_submitted):
        best_j   = int(sim_matrix[i].argmax())
        best_sim = max(0.0, float(sim_matrix[i, best_j]))
        top_scores.append(best_sim)

        if best_sim >= similarity_threshold:
            ref_sent = sents_reference[best_j]
            word_overlap = _word_overlap_ratio(sub_sent, ref_sent)
            is_direct = best_sim >= direct_threshold and word_overlap >= direct_word_overlap
            is_paraphrase = (best_sim >= paraphrase_threshold) and not is_direct
            match_type = "direct" if is_direct else ("paraphrase" if is_paraphrase else "similar")
            flagged.append({
                "submitted_sentence": sub_sent,
                "reference_sentence": ref_sent,
                "similarity":         round(best_sim, 4),
                "word_overlap":       round(word_overlap, 4),
                "is_direct":          is_direct,
                "is_paraphrase":      is_paraphrase,
                "match_type":         match_type,
            })

    avg_score = round(sum(top_scores) / len(top_scores), 4) if top_scores else 0.0
    flagged.sort(key=lambda x: x["similarity"], reverse=True)
    return flagged, avg_score

def get_embeddings(text: str) -> Dict[str, Any]:
    """Used by /preprocess endpoint for library document indexing."""
    sentences = split_sentences(text)
    if not sentences:
        return {"text": text, "sentences": [], "embeddings": [], "count": 0}
    embeddings = _model.encode(sentences, batch_size=32).tolist()
    return {
        "text":       text,
        "sentences":  sentences,
        "embeddings": embeddings,
        "count":      len(sentences)
    }

# ── Summary ───────────────────────────────────────────────────────────────────

def compute_overall_score(cosine_sim: float, paraphrase_score: float, has_sentences: bool) -> float:
    """Combine lexical TF-IDF similarity and semantic BERT score."""
    if not has_sentences:
        return round(cosine_sim, 4)
    return round(0.40 * cosine_sim + 0.60 * paraphrase_score, 4)


def build_summary(cosine_sim, paraphrase_score, flagged_count, total_sentences, overall_score=None):
    score = overall_score if overall_score is not None else cosine_sim
    pct = int(score * 100)
    cos_pct = int(cosine_sim * 100)
    para = int(paraphrase_score * 100)
    flagged_pct = int(flagged_count / total_sentences * 100) if total_sentences else 0
    if score >= 0.75:
        return f"Overall similarity is {pct}% (TF-IDF: {cos_pct}%, BERT semantic: {para}%) — strong evidence of plagiarism. {flagged_count} of {total_sentences} segments ({flagged_pct}%) flagged."
    elif score >= 0.45:
        return f"Overall similarity is {pct}% (TF-IDF: {cos_pct}%, BERT semantic: {para}%) — possible partial or paraphrased overlap. {flagged_count} segment(s) flagged."
    else:
        return f"Overall similarity is {pct}% (TF-IDF: {cos_pct}%, BERT semantic: {para}%) — likely original content. {flagged_count} segment(s) had minor overlap."

# ── Library Analysis ──────────────────────────────────────────────────────────

def analyze_library(submitted_text: str, library_docs: List[Dict]) -> Dict[str, Any]:
    """Compare submitted text against multiple library documents."""
    sents_sub = split_sentences(submitted_text)[:100]
    emb_sub = _model.encode(sents_sub, batch_size=32, convert_to_tensor=True) if sents_sub else None
    matches = []
    skipped_docs = []
    compared_count = 0

    for doc in library_docs:
        doc_id = str(doc.get("_id", ""))
        title = doc.get("title", "Unknown")
        ref_text = doc.get("text", "") or ""
        if not ref_text.strip() or ref_text.strip() == "[No text extracted]":
            skipped_docs.append({
                "id": doc_id,
                "title": title,
                "reason": "No extractable text available in library record",
            })
            continue

        compared_count += 1
        cosine_sim, tfidf_score = compute_tfidf_cosine(submitted_text, ref_text)

        # Use pre-stored sentences and embeddings when available
        sents_ref = doc.get("sentences") or split_sentences(ref_text)
        emb_ref = doc.get("embeddings") if doc.get("sentences") else None

        flagged, paraphrase_score = detect_similar_sentences(
            sents_sub,
            sents_ref,
            emb_sub=emb_sub,
            emb_ref=emb_ref,
        )
        overall_score = compute_overall_score(cosine_sim, paraphrase_score, bool(sents_sub and sents_ref))
        summary = build_summary(cosine_sim, paraphrase_score, len(flagged), len(sents_sub), overall_score)

        matches.append({
            "id":                    doc.get("_id", ""),
            "title":                 title,
            "overall_score":         overall_score,
            "cosine_similarity":     cosine_sim,
            "tfidf_score":           tfidf_score,
            "paraphrase_score":      paraphrase_score,
            "flagged_count":         len(flagged),
            "plagiarized_sentences": flagged[:15],
            "summary":               summary,
        })

    matches.sort(key=lambda x: x["overall_score"], reverse=True)

    return {
        "matches":            matches[:10],
        "total_library_size": len(library_docs),
        "coverage": {
            "available_documents": len(library_docs),
            "compared_documents":  compared_count,
            "skipped_documents":   len(skipped_docs),
            "skipped_reasons":     skipped_docs,
        },
        "summary":            f"Checked against {compared_count} of {len(library_docs)} documents. Top overall match: {matches[0]['overall_score']*100:.0f}%" if matches else "No matches found."
    }

# ── Public API ────────────────────────────────────────────────────────────────

def analyze(submitted_bytes, submitted_name, reference_bytes, reference_name):
    text_sub = extract_text(submitted_bytes, submitted_name)
    text_ref = extract_text(reference_bytes, reference_name)

    cosine_sim, tfidf_score = compute_tfidf_cosine(text_sub, text_ref)

    sents_sub = split_sentences(text_sub)
    sents_ref = split_sentences(text_ref)

    flagged, paraphrase_score = detect_similar_sentences(sents_sub, sents_ref)
    overall_score = compute_overall_score(cosine_sim, paraphrase_score, bool(sents_sub and sents_ref))
    summary = build_summary(cosine_sim, paraphrase_score, len(flagged), len(sents_sub), overall_score)

    return {
        "overall_score":         overall_score,
        "cosine_similarity":     cosine_sim,
        "tfidf_score":           tfidf_score,
        "paraphrase_score":      paraphrase_score,
        "plagiarized_sentences": flagged[:30],
        "summary":               summary,
        "stats": {
            "submitted_sentences": len(sents_sub),
            "reference_sentences": len(sents_ref),
            "flagged_sentences":   len(flagged),
        },
    }