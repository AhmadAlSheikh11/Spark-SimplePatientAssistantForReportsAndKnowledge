FROM python:3.13-slim
COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY deploy/wsgi.py /wsgi/wsgi.py
WORKDIR /app
ENV PYTHONPATH=/app:/wsgi PYTHONUNBUFFERED=1
CMD ["gunicorn", "--chdir", "/app", "-w", "2", "--worker-class", "gthread", "--threads", "8", "-b", "0.0.0.0:5000", "--access-logfile", "-", "wsgi:app"]
