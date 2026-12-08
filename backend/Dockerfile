FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DB_PATH=/data/sentinela.db

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# usuario sem privilegio; /data e o volume com o historico (sentinela.db). /status-pagina (volume do publicador) tambem
# e dele: o backend grava ali o aviso "publicar agora"; volume novo herda o dono da pasta da imagem
RUN useradd --system --uid 10001 --no-create-home sentinela \
    && mkdir -p /data /status-pagina && chown sentinela /data /status-pagina
USER sentinela
VOLUME /data
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/saude', timeout=4)" || exit 1

CMD ["uvicorn", "app.api:app", "--host", "0.0.0.0", "--port", "8000"]
