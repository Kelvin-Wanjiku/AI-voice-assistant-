# For running Milo's backend online later (any host that runs containers). Not needed on the laptop.
# Needs about 1 GB of memory for Milo's own voice. Settings come from environment variables
# (the same names as in .env); set DATABASE_URL to an online database so nothing is lost on restarts.
FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
RUN python -m app.voice.get_voices || echo "Voice download failed: Milo will use the browser's voice."
ENV API_DOCS=false
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
