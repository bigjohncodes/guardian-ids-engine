# Production-grade GuardianIds Engine
FROM python:3.12-slim

# Set environment variables for clean logging and behaviour
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

# Install system dependencies (libglib for OpenCV, build tools for InsightFace, curl for healthcheck)
RUN apt-get update && apt-get install -y \
    libglib2.0-0 \
    libgl1 \
    libsm6 \
    libxext6 \
    libxrender1 \
    curl \
    build-essential \
    python3-dev \
    && rm -rf /var/lib/apt/lists/*

# Add a non-root system user for security
RUN useradd -m guardian && chown -R guardian:guardian /app

# Upgrade core build tools
RUN pip install --no-cache-dir --upgrade pip setuptools wheel

# PRE-INSTALL CPU-ONLY TORCH
# Crucial: Avoids ~4GB of CUDA libraries being pulled by easyocr
RUN pip install --no-cache-dir torch torchvision \
    --index-url https://download.pytorch.org/whl/cpu

# AI Tooling and standard dependencies (heavy layers — cached independently)
RUN pip install --no-cache-dir --default-timeout=1000 --retries 10 \
    onnxruntime==1.18.1 \
    numpy==1.26.4 \
    opencv-python-headless==4.10.0.84

# EasyOCR with stability constraints (preventing tifffile hash mismatch)
RUN pip install --no-cache-dir --default-timeout=1000 --retries 10 \
    "tifffile<2026" \
    easyocr==1.7.1

# PRE-DOWNLOAD EASYOCR MODELS at build time
# This prevents cold-start delays and removes the need for internet access at runtime
# Models are downloaded to /root/.EasyOCR then moved so the guardian user can access them
RUN python3 -c "import easyocr; easyocr.Reader(['en'], gpu=False)" \
    && mkdir -p /home/guardian/.EasyOCR \
    && cp -r /root/.EasyOCR/. /home/guardian/.EasyOCR/ \
    && chown -R guardian:guardian /home/guardian/.EasyOCR

# Install remaining project dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir --default-timeout=1000 --retries 10 -r requirements.txt

# Switch to non-root user for execution
USER guardian

# Copy app files with correct ownership — prevents Permission Denied errors
COPY --chown=guardian:guardian . .

# Healthcheck to monitor API responsiveness
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]