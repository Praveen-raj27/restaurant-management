
FROM node:24-bookworm-slim

# Install Python and native libraries required by PaddleOCR
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    libgomp1 \
    libgl1 \
    libglib2.0-0 \
    libstdc++6 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node.js dependencies
COPY package*.json ./
RUN npm ci

# Generate Prisma client
COPY prisma ./prisma

RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" \
    npx prisma generate

# Create Python virtual environment and install OCR dependencies
COPY ocr-service/requirements.txt ./ocr-service/requirements.txt

RUN python3 -m venv /opt/ocr-venv \
    && /opt/ocr-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/ocr-venv/bin/pip install --no-cache-dir \
       -r ocr-service/requirements.txt

# Copy application source
COPY src ./src
COPY ocr-service ./ocr-service

ENV OMP_NUM_THREADS=2 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=2

# Fail the build if the bundled inference models are missing.
RUN test -s ocr-service/models/PP-OCRv5_mobile_det/inference.pdiparams \
    && test -s ocr-service/models/PP-OCRv5_mobile_rec/inference.pdiparams

ENV NODE_ENV=production
ENV PYTHON_EXECUTABLE=/opt/ocr-venv/bin/python

EXPOSE 5001

CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && npm start"]
