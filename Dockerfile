# ==============================================================================
# Stage 1: Build Vue 3 + Vite + Tailwind CSS v4 Frontend (Same-Origin /api)
# ==============================================================================
FROM node:22-slim AS frontend-builder

WORKDIR /frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend ./
ENV VITE_API_BASE_URL=""
RUN npm run build

# ==============================================================================
# Stage 2: Express 5 Backend + Python OR-Tools CP-SAT Worker + Static Frontend
# ==============================================================================
FROM node:22-slim

ENV NODE_ENV=production \
    PYTHON_BIN=/opt/venv/bin/python \
    MAX_CONCURRENT_JOBS=1 \
    PORT=4000 \
    FRONTEND_DIST=/app/frontend_dist \
    DB_ADAPTER=memory \
    COOKIE_SAMESITE=lax \
    COOKIE_SECURE=true

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python OR-Tools CP-SAT solver dependencies
COPY backend/worker/requirements.txt ./worker/requirements.txt
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/venv/bin/pip install --no-cache-dir -r ./worker/requirements.txt

# Install Backend Node.js production dependencies
COPY backend/package*.json ./
RUN npm ci --omit=dev

# Copy Backend application source & bundled DATA_A
COPY backend/src ./src
COPY backend/worker ./worker
COPY backend/data ./data
COPY backend/.env.example ./.env.example
COPY backend/API_CONTRACT.md ./API_CONTRACT.md

# Copy built Vue Frontend bundle for single-origin serving
COPY --from=frontend-builder /frontend/dist ./frontend_dist

EXPOSE 4000

CMD ["node", "src/server.js"]
