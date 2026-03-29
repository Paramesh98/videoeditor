# Auto Video Generator — Complete Architecture

---

## Overview

Upload audio → auto-generate video → AI agent edits on command → export 1080p/4K.

Three phases, one source of truth (Timeline JSON), one renderer (FFmpeg).

---

## Tech Stack

| Layer              | Technology                   | Purpose                                 |
| ------------------ | ---------------------------- | --------------------------------------- |
| Frontend           | Next.js 14 (App Router)      | UI, upload, preview, agent chat         |
| State              | Zustand                      | Timeline JSON in memory, UI state       |
| Backend            | NestJS                       | REST API, job orchestration             |
| Queue              | BullMQ + Redis               | Async render jobs, progress events      |
| Transcription      | whisper.cpp                  | Word-level timestamps from audio        |
| Keyword extraction | minimax API                  | Visual search query per segment         |
| Stock media        | Pexels API                   | Video and image clips                   |
| Rendering          | FFmpeg (VideoToolbox on Mac) | Assemble, caption, export               |
| AI agent           | MiniMax API                  | Conversational video editing            |
| Database           | SQLite (via Prisma)          | Projects, timeline versions, job status |
| Local storage      | Filesystem                   | Audio, clips, renders, cache            |

---

## Folder Structure

```
root/
├── frontend/                     # Next.js app
│   ├── app/
│   │   ├── page.tsx              # Upload screen
│   │   ├── project/[id]/
│   │   │   ├── page.tsx          # Preview + agent chat
│   │   │   └── export/page.tsx   # Export screen
│   ├── components/
│   │   ├── AudioUploader.tsx
│   │   ├── VideoPreview.tsx
│   │   ├── AgentChat.tsx
│   │   └── ProgressBar.tsx
│   ├── store/
│   │   └── timelineStore.ts      # Zustand — timeline JSON + UI state
│   └── lib/
│       └── api.ts                # API client
│
├── backend/                      # NestJS app
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── projects/             # Project CRUD
│   │   ├── pipeline/             # Phase 1: auto-generation
│   │   │   ├── pipeline.service.ts
│   │   │   ├── whisper.service.ts
│   │   │   ├── minimax.service.ts
│   │   │   ├── pexels.service.ts
│   │   │   └── timeline-builder.service.ts
│   │   ├── agent/                # Phase 2: MiniMax editing
│   │   │   ├── agent.service.ts
│   │   │   ├── tools/
│   │   │   │   ├── replace-clip.tool.ts
│   │   │   │   ├── update-caption.tool.ts
│   │   │   │   ├── adjust-timing.tool.ts
│   │   │   │   ├── add-overlay.tool.ts
│   │   │   │   └── change-transition.tool.ts
│   │   ├── renderer/             # FFmpeg wrapper
│   │   │   ├── renderer.service.ts
│   │   │   ├── ffmpeg.service.ts
│   │   │   └── jobs/
│   │   │       ├── full-render.job.ts
│   │   │       └── partial-render.job.ts
│   │   └── storage/
│   │       ├── storage.service.ts
│   │       └── cache.service.ts
│   ├── prisma/
│   │   └── schema.prisma
│   └── uploads/                  # Runtime storage
│       ├── audio/
│       ├── clips/                # Pexels cache
│       ├── renders/              # Full renders
│       └── segments/             # Partial segment renders
```

---

## Phase 1 — Auto-Generation Pipeline

### Step-by-step flow

```
1. User uploads audio
   → Stored at uploads/audio/{project_id}.mp3
   → Project row created in SQLite
   → BullMQ job dispatched: "generate"

2. whisper.cpp (child process)
   → Input: audio file path
   → Output: transcript with word-level timestamps
   → Stored on project record

3. Segment splitting
   → Split transcript into segments by pause / sentence boundary
   → Each segment: { id, start_sec, end_sec, text, words[] }

4. minimax API — visual keyword extraction (per segment)
   → Prompt: "Given this transcript segment, return a concise Pexels
              search query (3–5 words) that best represents the visual.
              Return only the query, nothing else."
   → Input: segment text + surrounding context
   → Output: search_query string per segment

5. Pexels API — fetch clips (per segment)
   → Search using the query
   → Download top 3 results to uploads/clips/
   → Store all 3 as search_alternatives in timeline JSON
   → Pick the best match as the active clip

6. Timeline JSON assembly
   → Build complete timeline JSON from all segments
   → Match clip durations to segment durations
   → Apply defaults: fade transitions, ken burns on images, word-by-word captions
   → Save to SQLite as version 1

7. FFmpeg full render
   → Read timeline JSON
   → For each segment: trim clip, apply effects, overlay caption
   → Concatenate all segments
   → Mix audio track
   → Output: uploads/renders/{project_id}_v1.mp4

8. Notify frontend via SSE / WebSocket
   → Progress events at each step
   → Final event: video URL ready
```

### whisper.cpp integration

```typescript
// backend/src/pipeline/whisper.service.ts
import { spawn } from 'child_process'

async transcribe(audioPath: string): Promise<Transcript> {
  return new Promise((resolve, reject) => {
    const proc = spawn('./whisper.cpp/main', [
      '-m', './models/ggml-base.en.bin',
      '-f', audioPath,
      '--output-json',
      '--word-tsp',        // word-level timestamps
      '-of', audioPath     // output file prefix
    ])
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error('whisper failed'))
      const json = JSON.parse(fs.readFileSync(audioPath + '.json', 'utf-8'))
      resolve(parseWhisperOutput(json))
    })
  })
}
```

### minimax keyword extraction

```typescript
// backend/src/pipeline/minimax.service.ts
async getVisualKeyword(segment: Segment, context: string): Promise<string> {
  const response = await anthropic.messages.create({
    model: 'minimax-2.5',
    max_tokens: 50,
    messages: [{
      role: 'user',
      content: `Transcript segment: "${segment.text}"
Context: "${context}"

Return a concise Pexels video search query (3-5 words) that best
represents a visual for this segment. Return ONLY the query.`
    }]
  })
  return response.content[0].text.trim()
}
```

### Pexels fetch + cache

```typescript
// backend/src/pipeline/pexels.service.ts
async fetchClips(query: string, durationSec: number): Promise<PexelsClip[]> {
  const results = await pexelsClient.videos.search({
    query,
    per_page: 3,
    min_duration: Math.floor(durationSec),
  })

  // Download all 3 to local cache
  const clips = await Promise.all(
    results.videos.map(v => this.downloadAndCache(v))
  )
  return clips  // [best, alt1, alt2]
}

// Cache check before hitting API
async downloadAndCache(video: Video): Promise<PexelsClip> {
  const localPath = `uploads/clips/pexels_${video.id}.mp4`
  if (!fs.existsSync(localPath)) {
    await downloadFile(video.video_files[0].link, localPath)
  }
  return { asset_id: `pexels_${video.id}`, url: video.video_files[0].link, local_path: localPath }
}
```

---

## Timeline JSON — Complete Schema

This is the single source of truth. FFmpeg reads it. The agent writes it. SQLite versions it.

```json
{
  "project_id": "proj_a1b2c3",
  "version": 1,
  "created_at": "2024-11-01T10:00:00Z",

  "audio": {
    "url": "/uploads/audio/proj_a1b2c3.mp3",
    "duration_sec": 142.4,
    "sample_rate": 44100,
    "normalized": true
  },

  "output": {
    "resolution": "1920x1080",
    "fps": 30,
    "format": "mp4",
    "codec": "h264_videotoolbox"
  },

  "global_style": {
    "caption_font": "Inter",
    "caption_color": "#FFFFFF",
    "caption_size": 48,
    "caption_position": "bottom-center",
    "caption_bg": "rgba(0,0,0,0.5)",
    "default_transition": "fade",
    "transition_duration_ms": 300
  },

  "segments": [
    {
      "id": "seg_001",
      "index": 0,

      "start_sec": 0.0,
      "end_sec": 4.2,
      "duration_sec": 4.2,

      "transcript": {
        "text": "the economy collapsed in 2008",
        "words": [
          { "word": "the", "t": 0.0, "end": 0.3 },
          { "word": "economy", "t": 0.3, "end": 0.9 },
          { "word": "collapsed", "t": 0.9, "end": 1.6 },
          { "word": "in", "t": 1.6, "end": 1.8 },
          { "word": "2008", "t": 1.8, "end": 2.4 }
        ]
      },

      "clip": {
        "source": "pexels",
        "asset_id": "pexels_8234712",
        "url": "https://videos.pexels.com/...",
        "local_path": "/uploads/clips/pexels_8234712.mp4",
        "type": "video",
        "trim_start_sec": 2.0,
        "trim_end_sec": 6.2,
        "search_query": "stock market crash 2008",
        "search_alternatives": [
          { "asset_id": "pexels_9910234", "local_path": "/uploads/clips/pexels_9910234.mp4" },
          { "asset_id": "pexels_1123456", "local_path": "/uploads/clips/pexels_1123456.mp4" }
        ]
      },

      "ken_burns": {
        "enabled": false,
        "zoom_from": 1.0,
        "zoom_to": 1.08,
        "direction": "top-left"
      },

      "transition_in": {
        "type": "fade",
        "duration_ms": 300
      },

      "caption": {
        "enabled": true,
        "mode": "word-by-word",
        "style_override": {}
      },

      "overlays": [],

      "music": null,

      "edit_history": []
    }
  ]
}
```

---

## Phase 2 — MiniMax Agent Editing

### How it works

```
User types: "Change the clip at 0:12 to something about fire"

→ Agent receives:
    - User message
    - Full timeline JSON (current version)
    - List of available tools

→ Agent decides:
    - Tool: replace_clip
    - Target segment: seg_003 (closest to 0:12)
    - Action: search Pexels("fire flames") → pick clip → update JSON

→ Backend:
    - Apply JSON diff
    - Increment version
    - Append to edit_history
    - Dispatch partial-render job for seg_003 only

→ Frontend:
    - Show updated preview
    - Highlight changed segment
```

### MiniMax API call structure

```typescript
// backend/src/agent/agent.service.ts
async processMessage(projectId: string, userMessage: string): Promise<AgentResponse> {
  const timeline = await this.getTimeline(projectId)

  const response = await minimaxClient.chat({
    model: 'minimax-text-01',
    messages: [
      {
        role: 'system',
        content: `You are a video editing agent. You have access to tools to modify
                  a video timeline. The current timeline JSON is provided with each
                  message. Always modify the minimum necessary to fulfil the request.

                  Current timeline:
                  ${JSON.stringify(timeline, null, 2)}`
      },
      { role: 'user', content: userMessage }
    ],
    tools: AGENT_TOOLS,
    tool_choice: 'auto'
  })

  return this.executeToolCall(response, timeline)
}
```

### Agent tool definitions

```typescript
// backend/src/agent/tools/definitions.ts

export const AGENT_TOOLS = [
  {
    name: "replace_clip",
    description: "Replace the video/image clip for a specific segment. Searches Pexels for a new clip.",
    parameters: {
      type: "object",
      properties: {
        segment_id: { type: "string", description: "The segment ID to update" },
        search_query: { type: "string", description: "Pexels search query for the new clip" },
        use_alternative: {
          type: "number",
          description: "Use pre-fetched alternative (0, 1, 2). Skip Pexels call if set.",
        },
      },
      required: ["segment_id"],
    },
  },
  {
    name: "update_caption",
    description: "Update the caption style or mode for a segment or globally.",
    parameters: {
      type: "object",
      properties: {
        segment_id: { type: "string", description: "Segment to update. Omit to update global style." },
        mode: { type: "string", enum: ["word-by-word", "full-line", "none"] },
        color: { type: "string", description: "Hex color e.g. #FFFFFF" },
        size: { type: "number", description: "Font size in px" },
        position: { type: "string", enum: ["bottom-center", "top-center", "center"] },
        bg: { type: "string", description: "CSS background e.g. rgba(0,0,0,0.5)" },
      },
      required: [],
    },
  },
  {
    name: "adjust_timing",
    description: "Adjust the start/end time of a segment. Shifts subsequent segments automatically.",
    parameters: {
      type: "object",
      properties: {
        segment_id: { type: "string" },
        new_end_sec: { type: "number", description: "New end time in seconds" },
        new_start_sec: { type: "number", description: "New start time in seconds" },
      },
      required: ["segment_id"],
    },
  },
  {
    name: "change_transition",
    description: "Change the transition type between two segments.",
    parameters: {
      type: "object",
      properties: {
        segment_id: { type: "string", description: "Segment where transition_in will be changed" },
        type: { type: "string", enum: ["fade", "slide-left", "slide-right", "zoom", "none"] },
        duration_ms: { type: "number" },
      },
      required: ["segment_id", "type"],
    },
  },
  {
    name: "add_overlay",
    description: "Add a text overlay to a segment.",
    parameters: {
      type: "object",
      properties: {
        segment_id: { type: "string" },
        content: { type: "string", description: "Text to display" },
        position_x: { type: "string", description: "e.g. 50%" },
        position_y: { type: "string", description: "e.g. 15%" },
        font_size: { type: "number" },
        color: { type: "string" },
        appear_at_sec: { type: "number", description: "Relative to segment start" },
        disappear_at_sec: { type: "number" },
      },
      required: ["segment_id", "content"],
    },
  },
  {
    name: "toggle_ken_burns",
    description: "Enable or disable Ken Burns (slow zoom) effect on a segment.",
    parameters: {
      type: "object",
      properties: {
        segment_id: { type: "string" },
        enabled: { type: "boolean" },
        zoom_from: { type: "number", description: "Start scale e.g. 1.0" },
        zoom_to: { type: "number", description: "End scale e.g. 1.08" },
        direction: { type: "string", enum: ["top-left", "top-right", "center", "bottom-left", "bottom-right"] },
      },
      required: ["segment_id", "enabled"],
    },
  },
];
```

### Tool execution

```typescript
// backend/src/agent/agent.service.ts
async executeToolCall(response: MinimaxResponse, timeline: TimelineJSON) {
  const toolCall = response.choices[0].message.tool_calls[0]
  const args = JSON.parse(toolCall.function.arguments)

  switch (toolCall.function.name) {
    case 'replace_clip': {
      const segment = timeline.segments.find(s => s.id === args.segment_id)

      if (args.use_alternative !== undefined) {
        // Use pre-fetched alternative — instant, no API call
        const alt = segment.clip.search_alternatives[args.use_alternative]
        segment.clip.asset_id = alt.asset_id
        segment.clip.local_path = alt.local_path
      } else {
        // Fetch new clip from Pexels
        const clips = await this.pexelsService.fetchClips(args.search_query, segment.duration_sec)
        segment.clip = { ...segment.clip, ...clips[0], search_query: args.search_query, search_alternatives: clips.slice(1) }
      }
      break
    }

    case 'update_caption': {
      if (args.segment_id) {
        const segment = timeline.segments.find(s => s.id === args.segment_id)
        Object.assign(segment.caption.style_override, args)
      } else {
        Object.assign(timeline.global_style, args)
      }
      break
    }

    // ... other tools
  }

  // Increment version + log edit
  timeline.version++
  const editedSegment = timeline.segments.find(s => s.id === args.segment_id)
  if (editedSegment) {
    editedSegment.edit_history.push({
      version: timeline.version,
      tool: toolCall.function.name,
      prompt: response.originalUserMessage,
      timestamp: new Date().toISOString()
    })
  }

  // Save new version to SQLite
  await this.saveTimelineVersion(timeline)

  // Partial re-render of affected segment only
  await this.rendererQueue.add('partial-render', {
    project_id: timeline.project_id,
    segment_id: args.segment_id,
    timeline
  })

  return { message: response.choices[0].message.content, timeline }
}
```

---

## FFmpeg Renderer

### Full render

```typescript
// backend/src/renderer/ffmpeg.service.ts
async renderFull(timeline: TimelineJSON): Promise<string> {
  const filterComplex: string[] = []
  const inputs: string[] = []

  timeline.segments.forEach((seg, i) => {
    inputs.push('-i', seg.clip.local_path)

    let filter = `[${i}:v]trim=${seg.clip.trim_start_sec}:${seg.clip.trim_end_sec},setpts=PTS-STARTPTS`

    // Ken Burns
    if (seg.ken_burns.enabled) {
      filter += `,zoompan=z='zoom+0.001':d=${Math.floor(seg.duration_sec * 30)}:s=1920x1080`
    }

    // Transition fade out
    if (seg.transition_in.type === 'fade') {
      filter += `,fade=t=in:st=0:d=${seg.transition_in.duration_ms / 1000}`
    }

    // Captions (drawtext filter)
    if (seg.caption.enabled && seg.caption.mode === 'word-by-word') {
      seg.transcript.words.forEach(w => {
        const style = { ...timeline.global_style, ...seg.caption.style_override }
        filter += `,drawtext=text='${w.word}':fontcolor=${style.caption_color}:fontsize=${style.caption_size}`
          + `:x=(w-text_w)/2:y=h-th-40`
          + `:enable='between(t,${w.t},${w.end})'`
      })
    }

    // Overlays
    seg.overlays.forEach(ov => {
      filter += `,drawtext=text='${ov.content}':fontsize=${ov.font_size}:fontcolor=${ov.color}`
        + `:x=${ov.position.x}:y=${ov.position.y}`
        + `:enable='between(t,${ov.appear_at_sec},${ov.disappear_at_sec})'`
    })

    filterComplex.push(`${filter}[v${i}]`)
  })

  const concatInputs = timeline.segments.map((_, i) => `[v${i}]`).join('')
  filterComplex.push(`${concatInputs}concat=n=${timeline.segments.length}:v=1:a=0[vout]`)

  const outputPath = `uploads/renders/${timeline.project_id}_v${timeline.version}.mp4`

  await this.runFFmpeg([
    ...inputs,
    '-i', timeline.audio.url,
    '-filter_complex', filterComplex.join(';'),
    '-map', '[vout]',
    '-map', `${timeline.segments.length}:a`,
    '-c:v', timeline.output.codec,
    '-c:a', 'aac',
    '-shortest',
    outputPath
  ])

  return outputPath
}
```

### Partial render (single segment)

```typescript
async renderSegment(segment: Segment, timeline: TimelineJSON): Promise<string> {
  const outputPath = `uploads/segments/${segment.id}_v${timeline.version}.mp4`

  // Render just this one segment
  await this.runFFmpeg([
    '-i', segment.clip.local_path,
    '-ss', String(segment.clip.trim_start_sec),
    '-to', String(segment.clip.trim_end_sec),
    // ... effects same as above for this segment only
    '-c:v', timeline.output.codec,
    outputPath
  ])

  return outputPath
}

// After partial render: stitch updated segment back into full video
async stitchSegment(projectId: string, segmentIndex: number, newSegmentPath: string): Promise<string> {
  // Replace segment at index in the existing render
  // Use FFmpeg concat with the new segment file
  // Output new full render
}
```

---

## Database Schema (Prisma)

```prisma
// backend/prisma/schema.prisma

model Project {
  id          String   @id @default(cuid())
  created_at  DateTime @default(now())
  updated_at  DateTime @updatedAt

  audio_path  String
  status      String   @default("pending")  // pending | generating | ready | error

  timelines   TimelineVersion[]
  jobs        Job[]
}

model TimelineVersion {
  id          String   @id @default(cuid())
  project_id  String
  version     Int
  json        String   // full timeline JSON blob
  created_at  DateTime @default(now())

  project     Project  @relation(fields: [project_id], references: [id])

  @@unique([project_id, version])
}

model Job {
  id          String   @id @default(cuid())
  project_id  String
  type        String   // generate | full-render | partial-render
  status      String   @default("queued")   // queued | running | done | failed
  progress    Int      @default(0)
  error       String?
  created_at  DateTime @default(now())

  project     Project  @relation(fields: [project_id], references: [id])
}
```

---

## API Routes (NestJS)

```
POST   /projects                    Create project
GET    /projects/:id                Get project + current timeline
POST   /projects/:id/upload         Upload audio file
GET    /projects/:id/status         Job status + progress (SSE)

GET    /projects/:id/timeline       Get current timeline JSON
GET    /projects/:id/timeline/:v    Get specific version (undo)
PUT    /projects/:id/timeline       Save timeline JSON (manual override)

POST   /projects/:id/generate       Trigger Phase 1 pipeline
POST   /projects/:id/render         Trigger full FFmpeg render
GET    /projects/:id/preview        Get latest render URL

POST   /projects/:id/agent          Send message to MiniMax agent
GET    /projects/:id/agent/history  Get agent conversation history

POST   /projects/:id/export         Trigger final export (1080p or 4K)
GET    /projects/:id/export/status  Export progress
GET    /projects/:id/export/url     Signed download URL
```

---

## Frontend State (Zustand)

```typescript
// frontend/store/timelineStore.ts

interface TimelineStore {
  timeline: TimelineJSON | null;
  selectedSegmentId: string | null;
  agentMessages: AgentMessage[];
  isGenerating: boolean;
  isRendering: boolean;
  renderProgress: number;

  // Actions
  setTimeline: (t: TimelineJSON) => void;
  updateSegment: (segmentId: string, patch: Partial<Segment>) => void;
  selectSegment: (id: string | null) => void;
  addAgentMessage: (msg: AgentMessage) => void;
  undo: () => void; // fetch previous version from API
}

export const useTimelineStore = create<TimelineStore>((set, get) => ({
  timeline: null,
  selectedSegmentId: null,
  agentMessages: [],
  isGenerating: false,
  isRendering: false,
  renderProgress: 0,

  setTimeline: (timeline) => set({ timeline }),

  updateSegment: (segmentId, patch) =>
    set((state) => ({
      timeline: {
        ...state.timeline!,
        segments: state.timeline!.segments.map((s) => (s.id === segmentId ? { ...s, ...patch } : s)),
      },
    })),

  selectSegment: (id) => set({ selectedSegmentId: id }),

  addAgentMessage: (msg) =>
    set((state) => ({
      agentMessages: [...state.agentMessages, msg],
    })),

  undo: async () => {
    const { timeline } = get();
    if (!timeline || timeline.version <= 1) return;
    const prev = await api.getTimelineVersion(timeline.project_id, timeline.version - 1);
    set({ timeline: prev });
  },
}));
```

---

## Phase 3 — Final Export

```typescript
// backend/src/renderer/renderer.service.ts
async exportFinal(projectId: string, resolution: '1080p' | '4k'): Promise<string> {
  const timeline = await this.getCurrentTimeline(projectId)

  const outputRes = resolution === '4k' ? '3840x2160' : '1920x1080'

  const outputPath = await this.ffmpegService.renderFull({
    ...timeline,
    output: {
      ...timeline.output,
      resolution: outputRes,
      codec: 'h264_videotoolbox'   // Mac hardware acceleration
    }
  })

  return outputPath
}
```

---

## Environment Variables

```env
# backend/.env

DATABASE_URL="file:./dev.db"
REDIS_URL="redis://localhost:6379"

ANTHROPIC_API_KEY=sk-ant-...
PEXELS_API_KEY=...
MINIMAX_API_KEY=...
MINIMAX_GROUP_ID=...

WHISPER_MODEL_PATH=./models/ggml-base.en.bin
WHISPER_BIN_PATH=./whisper.cpp/main

UPLOAD_DIR=./uploads
MAX_AUDIO_SIZE_MB=200
```

---

## Build Order

Build in this order — each step is testable before moving to the next.

```
1. Project scaffold
   └── NestJS + Next.js + Prisma + SQLite + BullMQ

2. Audio upload
   └── POST /projects + upload endpoint + file storage

3. whisper.cpp integration
   └── Child process wrapper → transcript JSON

4. minimax keyword extraction
   └── Per segment → search query string

5. Pexels fetch + cache
   └── Download top 3 clips per segment to filesystem

6. Timeline JSON builder
   └── Assemble full JSON from transcript + clips

7. FFmpeg full render (basic)
   └── No effects — just concatenate clips with audio

8. Frontend: upload + progress + preview
   └── Next.js page → upload → SSE progress → video player

9. FFmpeg effects
   └── Add captions, transitions, ken burns

10. MiniMax agent: replace_clip + update_caption
    └── Two tools only → verify partial re-render works

11. MiniMax agent: remaining tools
    └── adjust_timing, change_transition, add_overlay, toggle_ken_burns

12. Undo (timeline versioning)
    └── GET /timeline/:version → restore

13. Final export (1080p + 4K)
    └── Export job → download URL
```

---

## Key Design Decisions

**Timeline JSON is the only source of truth.** FFmpeg never gets called with ad-hoc parameters — it always reads from a timeline JSON. This makes every render reproducible and every edit reversible.

**Partial re-render on agent edits.** Only the affected segment is re-rendered, then stitched back. Edits feel near-instant instead of waiting for a full video render.

**Pexels alternatives pre-fetched.** Top 3 clips are downloaded at generation time. Agent clip swaps using alternatives skip the Pexels API entirely — instant swap, no network latency.

**minimax for keywords, MiniMax for editing.** minimax is better at structured extraction (keyword per segment). MiniMax handles the open-ended conversational editing loop. They do different jobs.

**BullMQ for all heavy work.** whisper, FFmpeg, and Pexels downloads all run as BullMQ jobs so the API never blocks. Progress is streamed back to the frontend via SSE.

**SQLite is fine for solo use.** If you go multi-user later, swap Prisma's datasource to PostgreSQL — the schema doesn't change.
