
import sys
import json
from pathlib import Path

import pypdfium2 as pdfium
from paddleocr import PaddleOCR


def log(message):
    print(message, file=sys.stderr, flush=True)


def to_list(value):
    if hasattr(value, "tolist"):
        return value.tolist()
    return value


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

        for text, score, polygon in zip(texts, scores, polygons):
            lines.append({
                "text": text,
                "confidence": round(float(score), 3),
                "polygon": to_list(polygon)
            })

        output.append({
            "page": page_number,
            "lines": lines
        })

    return output


def run_ocr(file_path):
    file_path = Path(file_path)

    if not file_path.is_file():
        raise FileNotFoundError("MENU_FILE_NOT_FOUND")


    ocr = PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False
    )


    output = []

    if file_path.suffix.lower() == ".pdf":

        pdf = pdfium.PdfDocument(str(file_path))

        try:

            for index in range(len(pdf)):
                page = pdf[index]

                try:

                    image = page.render(scale=1.5).to_pil().convert("RGB")

                  

                    image_path = file_path.parent / (
                        f"{file_path.stem}-page-{index + 1}.png"
                    )

                    image.save(image_path, format="PNG")


                    try:
                        output.extend(
                            extract_page(ocr, image_path, index + 1)
                        )
                    finally:
                        image_path.unlink(missing_ok=True)

                finally:
                    page.close()

        finally:
            pdf.close()

    else:

        output.extend(extract_page(ocr, file_path, 1))


    return output


def main():
    if len(sys.argv) != 2:
        raise ValueError("INVALID_ARGUMENTS")

    result = run_ocr(sys.argv[1])

    print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        log(f"OCR ERROR: {error}")
        sys.exit(1)
