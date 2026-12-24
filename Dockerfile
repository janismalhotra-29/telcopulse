FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TELCOPULSE_LOGIN=on
# LightGBM needs the OpenMP runtime.
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY src/ ./src/
COPY data/ ./data/
COPY churn_model.pkl mlflow.db ./
RUN useradd --create-home app && mkdir -p /app/store && chown -R app /app
USER app
EXPOSE 8000
# Accounts, customers and offers live in data/telcopulse.db. Set TELCOPULSE_DB to a mounted disk to keep them.
CMD ["sh", "-c", "uvicorn src.app:app --host 0.0.0.0 --port ${PORT:-8000}"]
