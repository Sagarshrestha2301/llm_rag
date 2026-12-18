# syntax=docker/dockerfile:1.7
# FastAPI RAG engine image. Build context is the repository root:
#   docker build -f infrastructure/docker/rag.Dockerfile -t ragar-rag .
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/cache/huggingface

WORKDIR /srv/rag

# libgl/libglib/libgomp support rapidocr-onnxruntime and PyMuPDF wheels on slim images.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY services/rag-engine/requirements.txt ./requirements.txt
# Install the CPU-only PyTorch wheel first so pip does not pull the CUDA stack.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install -r requirements.txt

COPY services/rag-engine/pyproject.toml ./
COPY services/rag-engine/app ./app

# /storage is the shared pdf_storage volume written by the API (uid 1000, node).
# Owning it as 1000 here means even if rag initialises an empty volume first,
# the API can still create per-user directories; mode 755 keeps PDFs readable.
RUN useradd --create-home --uid 10001 ragar \
    && mkdir -p /data /storage /cache/huggingface \
    && chown -R ragar:ragar /srv/rag /data /cache \
    && chown 1000:1000 /storage \
    && chmod 755 /storage

USER ragar
EXPOSE 8001

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=10 \
  CMD python -c "import os, urllib.request; req = urllib.request.Request('http://127.0.0.1:8001/internal/health', headers={'Authorization': 'Bearer ' + os.environ.get('RAG_SERVICE_TOKEN', '')}); urllib.request.urlopen(req, timeout=4).read()" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
