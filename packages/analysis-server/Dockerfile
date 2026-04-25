FROM python:3.11-slim

WORKDIR /app

# Install system dependencies for Bandit/Semgrep
RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml .
RUN pip install --no-cache-dir -e ".[dev]"

COPY vetrix_server ./vetrix_server

EXPOSE 8765

ENV VETRIX_HOST=0.0.0.0
ENV VETRIX_PORT=8765

CMD ["vetrix-server"]
