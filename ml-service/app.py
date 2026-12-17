import logging
import os
import json
from flask import Flask, Request, request, jsonify
from flask_cors import CORS
from plagiarism_engine import (
    analyze,
    analyze_library,
    extract_text,
    get_embeddings,
    detect_similar_sentences,
    split_sentences,
    compute_tfidf_cosine,
    build_summary
)
from cross_language_engine import (
    get_cross_language_status,
    analyze_cross_language_library,
    analyze_cross_language_pair,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class LargeRequest(Request):
    max_form_memory_size = 100 * 1024 * 1024


app = Flask(__name__)
app.request_class = LargeRequest
app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024
app.config["MAX_FORM_MEMORY_SIZE"] = 100 * 1024 * 1024
CORS(app)

ALLOWED_EXTENSIONS = {".pdf", ".txt", ".doc", ".docx"}
MAX_FILE_BYTES = 10 * 1024 * 1024

def _ext(filename):
    return "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

def _validate(file):
    if not file or file.filename == "":
        return "File missing"
    if _ext(file.filename) not in ALLOWED_EXTENSIONS:
        return f"Unsupported file type: {file.filename}"
    data = file.read()
    if len(data) > MAX_FILE_BYTES:
        return f"File too large: {file.filename}"
    file._cached_bytes = data
    return None

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})

@app.route("/extract", methods=["POST"])
def extract_endpoint():
    f = request.files.get("file")
    err = _validate(f)
    if err:
        return jsonify({"error": err}), 400
    try:
        text = extract_text(f._cached_bytes, f.filename)
        return jsonify({"text": text})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/preprocess", methods=["POST"])
def preprocess_endpoint():
    if request.is_json:
        body = request.get_json(silent=True) or {}
        text = body.get("text", "")
        if not text or not isinstance(text, str):
            return jsonify({"error": "No text provided"}), 400
        try:
            return jsonify(get_embeddings(text))
        except Exception as e:
            logger.exception("Preprocessing failed")
            return jsonify({"error": str(e)}), 500

    f = request.files.get("file")
    if not f:
        return jsonify({"error": "No file provided"}), 400
    err = _validate(f)
    if err:
        return jsonify({"error": err}), 400
    try:
        data = get_embeddings(extract_text(f._cached_bytes, f.filename))
        return jsonify(data)
    except Exception as e:
        logger.exception("Preprocessing failed")
        return jsonify({"error": str(e)}), 500

@app.route("/analyze", methods=["POST"])
def analyze_endpoint():
    submitted = request.files.get("submitted")
    reference = request.files.get("reference")
    for f in (submitted, reference):
        err = _validate(f)
        if err:
            return jsonify({"error": err}), 400
    try:
        result = analyze(
            submitted_bytes=submitted._cached_bytes,
            submitted_name=submitted.filename,
            reference_bytes=reference._cached_bytes,
            reference_name=reference.filename,
        )
        return jsonify(result)
    except Exception as e:
        logger.exception("Analysis failed")
        return jsonify({"error": str(e)}), 500

@app.route("/analyze-library", methods=["POST"])
def analyze_library_endpoint():
    submitted = request.files.get("submitted")
    err = _validate(submitted)
    if err:
        return jsonify({"error": err}), 400

    library_docs_json = request.form.get("library_docs")
    if not library_docs_json:
        return jsonify({"matches": [], "total_library_size": 0, "summary": "No library documents provided."})

    try:
        library_docs = json.loads(library_docs_json)
        submitted_text = extract_text(submitted._cached_bytes, submitted.filename)
        result = analyze_library(submitted_text, library_docs)
        return jsonify(result)
    except Exception as e:
        logger.exception("Library analysis failed")
        return jsonify({"error": str(e)}), 500

@app.route("/cross-language/status", methods=["GET"])
def cross_language_status_endpoint():
    return jsonify(get_cross_language_status())


@app.route("/analyze-cross-language", methods=["POST"])
def analyze_cross_language_endpoint():
    submitted = request.files.get("submitted")
    err = _validate(submitted)
    if err:
        return jsonify({"error": err}), 400

    try:
        submitted_text = extract_text(submitted._cached_bytes, submitted.filename)
        reference = request.files.get("reference")
        if reference and reference.filename:
            ref_err = _validate(reference)
            if ref_err:
                return jsonify({"error": ref_err}), 400
            reference_text = extract_text(reference._cached_bytes, reference.filename)
            result = analyze_cross_language_pair(submitted_text, reference_text, reference.filename)
            status = 200 if result.get("model_available", True) else 503
            return jsonify(result), status

        library_docs_json = request.form.get("library_docs")
        if not library_docs_json:
            return jsonify({"matches": [], "total_library_size": 0, "summary": "No library documents provided."})

        library_docs = json.loads(library_docs_json)
        result = analyze_cross_language_library(submitted_text, library_docs)
        status = 200 if result.get("model_available", True) else 503
        return jsonify(result), status
    except Exception as e:
        logger.exception("Cross-language analysis failed")
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)