FROM node:22-slim

ENV NODE_ENV=production \
    PYTHON_BIN=/opt/venv/bin/python \
    MAX_CONCURRENT_JOBS=1 \
    PORT=4000

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python solver dependencies in an isolated virtual environment
COPY worker/requirements.txt ./worker/requirements.txt
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/venv/bin/pip install --no-cache-dir -r ./worker/requirements.txt

# Install Node.js production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application source and bundled official sample data
COPY src ./src
COPY worker ./worker
COPY data ./data
COPY .env.example ./
COPY API_CONTRACT.md ./

EXPOSE 4000

CMD ["node", "src/server.js"]
