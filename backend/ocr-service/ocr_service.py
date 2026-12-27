"""Extract menu lines from PDF text layers or, when necessary, with PaddleOCR."""
import contextlib
import gc
import json
import os
import sys
from pathlib import Path

# Set thread limits before importing numerical libraries in constrained containers.
os.environ.setdefault("OMP_NUM_THREADS", "2")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "2")

import pypdfium2 as pdfium
from PIL import Image, ImageOps

MAX_IMAGE_SIDE = 1600
PDF_RENDER_SCALE = 1.2
MAX_PAGES = int(os.environ.get("MENU_OCR_MAX_PAGES", "30"))
MODEL_DIR = Path(__file__).resolve().parent / "models"


def log(message):
    print(message, file=sys.stderr, flush=True)


def create_ocr():
    from paddleocr import PaddleOCR
    log("Initializing mobile PaddleOCR")
    return PaddleOCR(
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="PP-OCRv5_mobile_rec",
        text_detection_model_dir=str(MODEL_DIR / "PP-OCRv5_mobile_det"),
        text_recognition_model_dir=str(MODEL_DIR / "PP-OCRv5_mobile_rec"),
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        text_det_limit_side_len=640,
        text_det_limit_type="max",
        text_recognition_batch_size=1,
        cpu_threads=2,
        device="cpu",
    )


def polygon(left, top, right, bottom):
    return [[left, top], [right, top], [right, bottom], [left, bottom]]


def extract_pdf_text(page, page_number):
    """Use PDF character boxes, keeping distant columns and prices separate."""
    if page.get_rotation() != 0:
        return []
    _, height = page.get_size()
    text_page = page.get_textpage()
    try:
        count = text_page.count_chars()
        if count > 100000:
            return []
        lines = []
        current = None

        def flush():
            nonlocal current
            if current and current["text"].strip():
                lines.append({
                    "text": current["text"].strip(),
                    "confidence": 1.0,
                    "polygon": polygon(current["left"], current["top"], current["right"], current["bottom"]),
                })
            current = None

        for index in range(count):
            char = text_page.get_text_range(index, 1)
            if not char or char in "\r\n":
                flush()
                continue
            if char.isspace():
                if current and not current["text"].endswith(" "):
                    current["text"] += " "
                continue
            try:
                left, bottom, right, top = text_page.get_charbox(index)
            except Exception:
                continue
            left, right = left * PDF_RENDER_SCALE, right * PDF_RENDER_SCALE
            top, bottom = (height - top) * PDF_RENDER_SCALE, (height - bottom) * PDF_RENDER_SCALE
            if right <= left or bottom <= top:
                continue
            if current:
                line_height = max(bottom - top, current["bottom"] - current["top"], 1)
                same_line = abs((top + bottom - current["top"] - current["bottom"]) / 2) < line_height * 0.55
                close = -line_height * 0.5 <= left - current["right"] <= line_height * 1.8
                if not same_line or not close:
                    flush()
            if not current:
                current = dict(text=char, left=left, top=top, right=right, bottom=bottom)
            else:
                current["text"] += char
                current["left"] = min(current["left"], left)
                current["right"] = max(current["right"], right)
                current["top"] = min(current["top"], top)
                current["bottom"] = max(current["bottom"], bottom)
        flush()
        # A scanned page may contain only a page number or a small text overlay.
        if sum(len(line["text"]) for line in lines) < 20 or len(lines) < 3:
            return []
        return [{"page": page_number, "lines": lines}]
    finally:
        text_page.close()


def extract_image(ocr, image, page_number):
    import numpy as np
    # Paddle expects BGR arrays. Avoid intermediate PNG/JPEG files.
    pixels = np.asarray(image.convert("RGB"))[:, :, ::-1].copy()
    results = ocr.predict(input=pixels)
    output = []
    for result in results:
        data = result.json
        data = data.get("res", data)
        lines = []
        for text, score, poly in zip(data.get("rec_texts", []), data.get("rec_scores", []), data.get("rec_polys", [])):
            lines.append({
                "text": text,
                "confidence": round(float(score), 3),
                "polygon": poly.tolist() if hasattr(poly, "tolist") else poly,
            })
        output.append({"page": page_number, "lines": lines})
    return output


def run_ocr(file_path):
    file_path = Path(file_path)
    output = []
    ocr = None

    def get_ocr():
        nonlocal ocr
        if ocr is None:
            ocr = create_ocr()
        return ocr

    if file_path.suffix.lower() == ".pdf":
        pdf = pdfium.PdfDocument(str(file_path))
        try:
            if len(pdf) > MAX_PAGES:
                raise ValueError("MENU_PDF_TOO_MANY_PAGES")
            for index in range(len(pdf)):
                page = pdf[index]
                try:
                    lines = extract_pdf_text(page, index + 1)
                    if lines:
                        output.extend(lines)
                        continue
                    log(f"OCR PDF page {index + 1}")
                    width, height = page.get_size()
                    scale = min(PDF_RENDER_SCALE, MAX_IMAGE_SIDE / max(width, height))
                    bitmap = page.render(scale=scale)
                    try:
                        with bitmap.to_pil() as image:
                            output.extend(extract_image(get_ocr(), image, index + 1))
                    finally:
                        bitmap.close()
                finally:
                    page.close()
                gc.collect()
        finally:
            pdf.close()
    else:
        with Image.open(file_path) as original:
            image = ImageOps.exif_transpose(original)
            try:
                image.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE), Image.Resampling.LANCZOS)
                output.extend(extract_image(get_ocr(), image, 1))
            finally:
                if image is not original:
                    image.close()
    return output


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("INVALID_ARGUMENTS")
        # Paddle may write progress output to stdout. Keep stdout machine-readable.
        with contextlib.redirect_stdout(sys.stderr):
            result = run_ocr(sys.argv[1])
        print(json.dumps(result, ensure_ascii=False), flush=True)
    except Exception as error:
        log(f"OCR ERROR: {error}")
        sys.exit(1)
