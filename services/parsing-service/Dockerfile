FROM python:3.12-slim
WORKDIR /app
COPY services/parsing-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN python -m spacy download en_core_web_sm
COPY services/parsing-service/app/ ./app/
EXPOSE 4005
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "4005"]
