# syntax=docker/dockerfile:1.7
# RAGar RAG engine — Hugging Face Spaces "Docker" image (free CPU Basic tier:
# 2 vCPU / 16 GB RAM). Build context for this file is the STAGED Space repo
# (see infrastructure/spaces/publish-rag-engine.ps1), which contains only:
#   Dockerfile  README.md  requirements.txt  pyproject.toml  app/
#
# HF Spaces expect the app to listen on the port declared in README.md
# (app_port). We use 7860, the Spaces default.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/home/user/.cache/huggingface

WORKDIR /srv/rag

# libgl/libglib/libgomp support rapidocr-onnxruntime and PyMuPDF wheels on slim images.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./requirements.txt
# Install the CPU-only PyTorch wheel first so pip does not pull the CUDA stack.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install -r requirements.txt

COPY pyproject.toml ./
COPY app ./app

# HF Spaces convention: run as a non-root user with UID 1000.
# Writable, engine-local directories live under /home/user:
#   /home/user/data      workspaces (chunks, page text, caches) — ephemeral on Spaces
#   /home/user/storage   PDF storage root — ephemeral; ingestion should use bytes/R2
#   /home/user/.cache    HuggingFace model cache (embedding model downloaded at boot)
RUN useradd --create-home --uid 1000 user \
    && mkdir -p /home/user/data /home/user/storage /home/user/.cache/huggingface \
    && chown -R user:user /srv/rag /home/user

USER user
EXPOSE 7860

# No HEALTHCHECK: HF's proxy handles liveness; the engine stays private (service token).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
