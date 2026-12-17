import re
import logging
from typing import List, Dict, Any, Optional

from sentence_transformers import SentenceTransformer, util

logger = logging.getLogger(__name__)

MULTILINGUAL_MODEL_NAME = "paraphrase-multilingual-MiniLM-L12-v2"
_ml_model: Optional[SentenceTransformer] = None
_ml_model_error: Optional[str] = None


def get_multilingual_model() -> Optional[SentenceTransformer]:
    """Load the multilingual Sentence-BERT model lazily without altering English BERT."""
    global _ml_model, _ml_model_error
    if _ml_model is not None:
        return _ml_model
    if _ml_model_error is not None:
        return None
    try:
        try:
            _ml_model = SentenceTransformer(MULTILINGUAL_MODEL_NAME, local_files_only=True)
        except Exception:
            _ml_model = SentenceTransformer(MULTILINGUAL_MODEL_NAME)
        return _ml_model
    except Exception as exc:
        _ml_model_error = str(exc)
        logger.warning("Multilingual model unavailable: %s", exc)
        return None


def get_cross_language_status() -> Dict[str, Any]:
    model = get_multilingual_model()
    if model is not None:
        return {
            "available": True,
            "model": MULTILINGUAL_MODEL_NAME,
            "supported_languages": ["English", "Hindi"],
        }
    return {
        "available": False,
        "model": MULTILINGUAL_MODEL_NAME,
        "supported_languages": ["English", "Hindi"],
        "error": _ml_model_error or "Model not downloaded",
        "install_instructions": (
            f"Run: python -c \"from sentence_transformers import SentenceTransformer; "
            f"SentenceTransformer('{MULTILINGUAL_MODEL_NAME}')\" with internet access."
        ),
    }


def detect_language(text: str) -> Dict[str, Any]:
    """Detect English vs Hindi (Devanagari script) deterministically."""
    if not text or not text.strip():
        return {"code": "unknown", "label": "Unknown", "hindi_ratio": 0.0, "english_ratio": 0.0}

    devanagari_chars = len(re.findall(r"[\u0900-\u097F]", text))
    latin_chars = len(re.findall(r"[A-Za-z]", text))
    total = devanagari_chars + latin_chars

    if total == 0:
        return {"code": "unknown", "label": "Unknown", "hindi_ratio": 0.0, "english_ratio": 0.0}

    hi_ratio = round(devanagari_chars / total, 4)
    en_ratio = round(latin_chars / total, 4)

    if hi_ratio >= 0.70:
        code, label = "hi", "Hindi"
    elif en_ratio >= 0.70:
        code, label = "en", "English"
    elif hi_ratio >= 0.15 and en_ratio >= 0.15:
        code, label = "mixed", "Mixed (English & Hindi)"
    elif hi_ratio > en_ratio:
        code, label = "hi", "Hindi"
    else:
        code, label = "en", "English"

    return {
        "code": code,
        "label": label,
        "hindi_ratio": hi_ratio,
        "english_ratio": en_ratio,
    }


def split_multilingual_sentences(text: str) -> List[str]:
    """Split English and Hindi text on line breaks, punctuation, and Devanagari danda."""
    segments: List[str] = []
    for raw_line in text.splitlines():
        line = re.sub(r"^\s*[•\-\*\u2022]+\s*", "", raw_line).strip()
        if not line:
            continue
        parts = re.split(r"(?<=[.!?।॥])\s+", line)
        for part in parts:
            cleaned = part.strip()
            if len(cleaned.split()) >= 4:
                segments.append(cleaned)
    return segments


def _compare_sentence_sets(
    model: SentenceTransformer,
    sents_sub: List[str],
    sents_ref: List[str],
    emb_sub=None,
    similarity_threshold: float = 0.45,
    match_threshold: float = 0.65,
):
    sents_sub = sents_sub[:100]
    sents_ref = sents_ref[:100]
    if not sents_sub or not sents_ref:
        return [], 0.0

    if emb_sub is None:
        emb_sub = model.encode(sents_sub, batch_size=32, convert_to_tensor=True)
    emb_ref = model.encode(sents_ref, batch_size=32, convert_to_tensor=True)
    sim_matrix = util.cos_sim(emb_sub, emb_ref).cpu().numpy()

    flagged = []
    top_scores = []

    for i, sub_sent in enumerate(sents_sub):
        best_j = int(sim_matrix[i].argmax())
        best_sim = max(0.0, float(sim_matrix[i, best_j]))
        top_scores.append(best_sim)

        if best_sim >= similarity_threshold:
            ref_sent = sents_ref[best_j]
            flagged.append({
                "submitted_sentence": sub_sent,
                "reference_sentence": ref_sent,
                "submitted_language": detect_language(sub_sent)["label"],
                "reference_language": detect_language(ref_sent)["label"],
                "similarity": round(best_sim, 4),
                "is_cross_lingual_match": best_sim >= match_threshold,
            })

    avg_score = round(sum(top_scores) / len(top_scores), 4) if top_scores else 0.0
    flagged.sort(key=lambda x: x["similarity"], reverse=True)
    return flagged, avg_score


def analyze_cross_language_pair(submitted_text: str, reference_text: str, reference_title: str = "Reference Document") -> Dict[str, Any]:
    model = get_multilingual_model()
    sub_lang = detect_language(submitted_text)
    ref_lang = detect_language(reference_text)

    if model is None:
        return {
            "model_available": False,
            "error": _ml_model_error or "Multilingual model is not available.",
            "install_instructions": get_cross_language_status()["install_instructions"],
            "submitted_language": sub_lang,
            "matches": [],
        }

    sents_sub = split_multilingual_sentences(submitted_text)[:100]
    sents_ref = split_multilingual_sentences(reference_text)[:100]
    flagged, semantic_score = _compare_sentence_sets(model, sents_sub, sents_ref)
    is_cross_language = sub_lang["code"] != ref_lang["code"] or "mixed" in (sub_lang["code"], ref_lang["code"])

    summary = (
        f"Cross-language comparison ({sub_lang['label']} vs {ref_lang['label']}) scored {int(semantic_score * 100)}% "
        f"semantic similarity using {MULTILINGUAL_MODEL_NAME}. {len(flagged)} segment(s) matched."
    )

    return {
        "model_available": True,
        "model": MULTILINGUAL_MODEL_NAME,
        "submitted_language": sub_lang,
        "matches": [{
            "id": "1v1-cross-lang",
            "title": reference_title,
            "reference_language": ref_lang,
            "is_cross_language_pair": is_cross_language,
            "cross_language_similarity": semantic_score,
            "flagged_count": len(flagged),
            "matched_sentences": flagged[:25],
            "summary": summary,
        }],
        "total_library_size": 1,
        "summary": summary,
    }


def analyze_cross_language_library(submitted_text: str, library_docs: List[Dict[str, Any]]) -> Dict[str, Any]:
    model = get_multilingual_model()
    sub_lang = detect_language(submitted_text)

    if model is None:
        return {
            "model_available": False,
            "error": _ml_model_error or "Multilingual model is not available.",
            "install_instructions": get_cross_language_status()["install_instructions"],
            "submitted_language": sub_lang,
            "matches": [],
            "total_library_size": len(library_docs),
        }

    sents_sub = split_multilingual_sentences(submitted_text)[:100]
    emb_sub = model.encode(sents_sub, batch_size=32, convert_to_tensor=True) if sents_sub else None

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

        ref_lang = detect_language(ref_text)
        sents_ref = split_multilingual_sentences(ref_text)[:100]
        if not sents_ref:
            skipped_docs.append({
                "id": doc_id,
                "title": title,
                "reason": "Document has fewer than 4 words per segment for sentence-level comparison",
            })
            continue

        compared_count += 1
        flagged, semantic_score = _compare_sentence_sets(model, sents_sub, sents_ref, emb_sub=emb_sub)
        is_cross_language = sub_lang["code"] != ref_lang["code"] or "mixed" in (sub_lang["code"], ref_lang["code"])

        summary = (
            f"Cross-language comparison ({sub_lang['label']} vs {ref_lang['label']}) scored {int(semantic_score * 100)}% "
            f"semantic similarity. {len(flagged)} segment(s) matched."
        )

        matches.append({
            "id": doc_id,
            "title": title,
            "reference_language": ref_lang,
            "is_cross_language_pair": is_cross_language,
            "cross_language_similarity": semantic_score,
            "flagged_count": len(flagged),
            "matched_sentences": flagged[:15],
            "summary": summary,
        })

    matches.sort(key=lambda x: x["cross_language_similarity"], reverse=True)

    return {
        "model_available": True,
        "model": MULTILINGUAL_MODEL_NAME,
        "submitted_language": sub_lang,
        "matches": matches[:10],
        "total_library_size": len(library_docs),
        "coverage": {
            "available_documents": len(library_docs),
            "compared_documents": compared_count,
            "skipped_documents": len(skipped_docs),
            "skipped_reasons": skipped_docs,
            "scope": "internal_library",
            "note": "Results are limited to documents available in the internal PlagScan library (external internet sources are not scanned).",
        },
        "summary": (
            f"Checked {sub_lang['label']} submission against {compared_count} of {len(library_docs)} library documents. "
            f"Top cross-language similarity: {matches[0]['cross_language_similarity'] * 100:.0f}%."
            if matches else f"No matching segments found across {compared_count} compared library documents."
        ),
    }
