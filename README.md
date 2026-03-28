# FacelessVideo

> Turn audio into professional faceless videos. Auto stock footage, text overlays, transitions, effects — all from a voice recording. Full AI copilot control. 100% free & local.

## Quick Start

```bash
# Backend
cd backend
npm install
cp .env.example .env  # Add your PEXELS_API_KEY and MINIMAX_API_KEY
npx prisma generate
npx prisma db push
npm run dev  # Runs on :3001

# Frontend (new terminal)
cd frontend
npm install
npm run dev  # Runs on :3000
```

## Features

- **Auto-generation**: Upload audio → Whisper transcribes → MiniMax extracts keywords → Pexels searches → Timeline assembled automatically
- **AI Copilot**: Chat with MiniMax to edit your video ("Replace clip at 0:05 with sunset", "Make captions yellow")
- **Visual Timeline**: Drag-and-drop editor with real-time preview
- **Word-by-word captions**: Karaoke-style text from speech
- **Ken Burns effects**: Smooth zoom on images
- **Transitions**: Fade, slide, zoom between clips
- **Version history**: Every edit increments version. Undo = revert to previous JSON snapshot
- **Pre-fetched alternatives**: Top 3 Pexels results cached per segment for instant AI swaps
- **Export**: 1080p or 4K MP4

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 15 + React 19 + Zustand |
| Backend | NestJS + Prisma + SQLite |
| AI | MiniMax M2.7 (keyword extraction + editing agent) |
| Transcription | whisper.cpp (local, free) |
| Stock Media | Pexels API (free, 20k/month) |
| Rendering | FFmpeg (local, Mac VideoToolbox) |

## Environment Variables

```env
PEXELS_API_KEY=your_key       # Free from pexels.com/api
MINIMAX_API_KEY=your_key      # For AI editing
FFMPEG_PATH=ffmpeg            # Usually in PATH
WHISPER_BIN_PATH=./tools/whisper.cpp/main  # Optional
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
