# Menu import deployment

Deploy the backend with the Dockerfile and apply Prisma migrations before starting the new application. The Dockerfile's existing startup command runs `npx prisma migrate deploy`. For a non-Docker deployment, install the Python requirements and set `PYTHON_EXECUTABLE` to the virtual environment's Python executable.

The mobile PaddleOCR model files are included under `ocr-service/models`. Keep these files in the deployment. Selectable-text PDFs use the PDF text layer when available. Scanned pages and images use PaddleOCR.

Uploads are stored temporarily in PostgreSQL while processing. The worker processes one import at a time per backend instance, renews its lease, and recovers interrupted jobs. Source files are removed after success or final failure. Older interrupted imports without a stored source must be uploaded again.

Optional settings:

- `MENU_OCR_TIMEOUT_MS` defaults to 600000 per attempt, bounded to 30000–1800000.
- `MENU_OCR_MAX_PAGES` defaults to 30.

PaddleOCR still needs CPU and memory. If Render terminates the instance for exceeding its memory limit, use a smaller file, a larger instance, or a separate OCR worker with sufficient memory. Check backend logs for `Menu OCR failed` and `Menu import worker failed`.
