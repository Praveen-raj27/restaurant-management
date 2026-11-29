
import sys
import json
import gc
from pathlib import Path

import pypdfium2 as pdfium
from PIL import Image
from paddleocr import PaddleOCR


# Keep OCR memory usage lower.
MAX_IMAGE_SIDE = 1600
PDF_RENDER_SCALE = 1.2
DETECTION_LIMIT = 640


def log(message):
    print(message, file=sys.stderr, flush=True)


def to_list(value):
    if hasattr(value, "tolist"):
        return value.tolist()
    return value


def create_ocr():
    log("Initializing lightweight PaddleOCR...")

    return PaddleOCR(
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="PP-OCRv5_mobile_rec",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        text_det_limit_side_len=DETECTION_LIMIT,
        text_det_limit_type="max",
        text_recognition_batch_size=1,
        device="cpu",
    )


def prepare_image(image_path, output_path):
    """
    Resize large images before OCR to reduce inference memory.
    Preserve aspect ratio.
    """
    with Image.open(image_path) as image:
        image = image.convert("RGB")

        image.thumbnail(
            (MAX_IMAGE_SIDE, MAX_IMAGE_SIDE),
            Image.Resampling.LANCZOS,
        )

        image.save(
            output_path,
            format="JPEG",
            quality=90,
            optimize=True,
        )


def extract_page(ocr, image_path, page_number):
    results = ocr.predict(input=str(image_path))

    output = []

    for result in results:
        data = result.json

        if "res" in data:
            data = data["res"]

        texts = data.get("rec_texts", [])
        scores = data.get("rec_scores", [])
        polygons = data.get("rec_polys", [])

        lines = []

        for text, score, polygon in zip(
            texts,
            scores,
            polygons,
        ):
            lines.append({
                "text": text,
                "confidence": round(float(score), 3),
                "polygon": to_list(polygon),
            })

        output.append({
            "page": page_number,
            "lines": lines,
        })

    return output


def run_ocr(file_path):
    file_path = Path(file_path)

    if not file_path.is_file():
        raise FileNotFoundError("MENU_FILE_NOT_FOUND")

    ocr = create_ocr()

    output = []

    if file_path.suffix.lower() == ".pdf":
        pdf = pdfium.PdfDocument(str(file_path))

        try:
            for index in range(len(pdf)):
                log(f"Processing PDF page {index + 1}")

                page = pdf[index]

                try:
                    image = page.render(
                        scale=PDF_RENDER_SCALE
                    ).to_pil()

                    try:
                        raw_image_path = (
                            file_path.parent /
                            f"raw-page-{index + 1}.png"
                        )

                        processed_image_path = (
                            file_path.parent /
                            f"processed-page-{index + 1}.jpg"
                        )

                        image.save(raw_image_path, format="PNG")

                    finally:
                        image.close()

                    try:
                        prepare_image(
                            raw_image_path,
                            processed_image_path,
                        )

                        output.extend(
                            extract_page(
                                ocr,
                                processed_image_path,
                                index + 1,
                            )
                        )

                    finally:
                        raw_image_path.unlink(missing_ok=True)
                        processed_image_path.unlink(missing_ok=True)

                    gc.collect()

                finally:
                    page.close()

        finally:
            pdf.close()

    else:
        log("Processing image")

        processed_image_path = (
            file_path.parent /
            f"processed-{file_path.stem}.jpg"
        )

        try:
            prepare_image(
                file_path,
                processed_image_path,
            )

            output.extend(
                extract_page(
                    ocr,
                    processed_image_path,
                    1,
                )
            )

        finally:
            processed_image_path.unlink(missing_ok=True)

    del ocr
    gc.collect()

    return output


def main():
    if len(sys.argv) != 2:
        raise ValueError("INVALID_ARGUMENTS")

    result = run_ocr(sys.argv[1])

    print(
        json.dumps(result, ensure_ascii=False),
        flush=True,
    )


if __name__ == "__main__":
    try:
        main()

    except Exception as error:
        log(f"OCR ERROR: {error}")
        sys.exit(1)
