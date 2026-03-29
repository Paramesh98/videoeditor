# FacelessVideo

> Turn audio into professional faceless videos. Auto stock footage, text overlays, transitions, effects — all from a voice recording. Full AI copilot control. 100% free & local.

## Quick Start (Docker — Recommended)

```bash
# 1. Edit .env with your API keys (optional — works without them using mock data)
#    Get a free Pexels key from https://www.pexels.com/api/

# 2. Start everything
./start.sh
# OR:
docker compose up --build

# 3. Open http://localhost:3000
```

Frontend: http://localhost:3000  
Backend API: http://localhost:3001/api

**Included in Docker**: whisper.cpp (built from source), FFmpeg, whisper base model (~148MB)

### Without Docker (Local Dev)

```bash
# Backend
cd backend
npm install
cp .env.example .env  # Add your API keys
npx prisma generate
npx prisma db push
npm run dev  # Runs on :3001

# Frontend (new terminal)
cd frontend
npm install
npm run dev  # Runs on :3000
```

**Local prerequisites**: Node.js 20+, FFmpeg (`brew install ffmpeg`), optionally whisper.cpp for real transcription.

## Features

- **Auto-generation**: Upload audio → Whisper transcribes → AI extracts keywords → Pexels fetches clips → Timeline assembled
- **AI Copilot**: Chat with MiniMax to edit ("Replace clip at 0:05 with sunset", "Make captions yellow")
- **Visual Timeline**: Multi-track editor with real-time preview
- **Word-by-word captions**: Karaoke-style text synced to speech
- **Ken Burns effects**: Smooth zoom/pan on images
- **Transitions**: Fade, slide, zoom between clips
- **Version history**: Every edit increments version, undo by reverting
- **Pre-fetched alternatives**: Top 3 Pexels results cached for instant clip swaps
- **Export**: 1080p or 4K MP4 via FFmpeg

## Resource Usage (16GB RAM)

- Backend container: limited to 8GB (whisper + FFmpeg rendering)
- Frontend container: limited to 2GB
- Whisper base model: ~148MB disk, ~200MB RAM during transcription
- FFmpeg: uses hardware acceleration when available

## Tech Stack

| Layer          | Technology                                        |
| -------------- | ------------------------------------------------- |
| Frontend       | Next.js 14 + React 18 + Zustand                   |
| Backend        | NestJS 10 + Prisma + SQLite                       |
| AI             | MiniMax M2.7 (keyword extraction + editing agent) |
| Transcription  | whisper.cpp (local, free)                         |
| Stock Media    | Pexels API (free, 20k/month)                      |
| Rendering      | FFmpeg (local)                                    |
| Infrastructure | Docker Compose                                    |

## Environment Variables

Edit `backend/.env` or pass via docker-compose:

```env
PEXELS_API_KEY=your_key       # Free from pexels.com/api
MINIMAX_API_KEY=your_key      # For AI editing (optional)
FFMPEG_PATH=ffmpeg            # Usually in PATH
WHISPER_BIN_PATH=./tools/whisper.cpp/main
WHISPER_MODEL_PATH=./tools/models/ggml-base.bin
```

## AI Copilot Commands

- "Replace the photo at 0:05 with a city skyline"
- "Make all captions yellow"
- "Add fade transitions between all clips"
- "Change text at 0:15 to 'Subscribe now'"
- "Enable zoom effect on image at 0:20"

## Project Structure

```
videoeditor/
├── backend/           # NestJS API
│   ├── src/
│   │   ├── projects/  # CRUD + timeline versioning
│   │   ├── pipeline/  # Whisper + MiniMax keywords + Pexels
│   │   ├── agent/     # MiniMax editing agent (6 tools)
│   │   ├── renderer/  # FFmpeg rendering
│   │   └── storage/   # Prisma (SQLite)
│   └── prisma/
├── frontend/          # Next.js UI
│   └── src/
│       ├── app/       # Pages (landing, projects, editor)
│       ├── components/# UI components
│       └── stores/    # Zustand state
└── README.md
```

## License

MIT
