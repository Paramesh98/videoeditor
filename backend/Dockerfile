FROM node:20-bookworm-slim

# Install system dependencies: FFmpeg, build tools for whisper.cpp
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    git \
    build-essential \
    cmake \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Build whisper.cpp (use stable release tag)
RUN git clone --depth 1 --branch v1.7.3 https://github.com/ggerganov/whisper.cpp.git /app/tools/whisper.cpp && \
    cd /app/tools/whisper.cpp && \
    cmake -B build -DCMAKE_C_FLAGS="-Wno-stringop-overflow" -DCMAKE_CXX_FLAGS="-Wno-stringop-overflow" && \
    cmake --build build --config Release -j$(nproc) && \
    cp build/bin/whisper-cli /app/tools/whisper.cpp/main 2>/dev/null || \
    cp build/bin/main /app/tools/whisper.cpp/main 2>/dev/null || \
    echo "whisper binary built"

# Download whisper base model (small enough for 16GB RAM)
RUN mkdir -p /app/tools/models && \
    curl -L -o /app/tools/models/ggml-base.bin \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin

# Install dependencies
COPY package.json ./
RUN npm install

# Copy prisma schema and generate client
COPY prisma ./prisma/
ENV DATABASE_URL=file:./dev.db
RUN npx prisma generate

# Copy source code
COPY tsconfig.json ./
COPY src ./src/

# Create upload directories
RUN mkdir -p uploads

EXPOSE 3001

CMD ["sh", "-c", "npx prisma db push && npm run dev"]
