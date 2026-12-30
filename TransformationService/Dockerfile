FROM python:3.13-slim-bookworm
WORKDIR /app/TransformationService
COPY pyproject.toml .
RUN pip install --no-cache-dir .
COPY main.py database.py transformer.py protocol_client.py github_profile.py .
USER 65534
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
