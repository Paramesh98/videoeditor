import { Injectable, Inject, forwardRef } from "@nestjs/common";
import { ProjectsService } from "../projects/projects.service";
import { execSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { v4 as uuid } from "uuid";

// ─── Types ──────────────────────────────────────────────────

interface WhisperWord {
  word: string;
  t: number;
  end: number;
}
interface WhisperSegment {
  text: string;
  words: WhisperWord[];
  start: number;
  end: number;
}
interface PexelsClip {
  asset_id: string;
  url: string;
  local_path: string;
  thumbnail_url: string;
  type: "image" | "video";
  pexels_id: number;
  width: number;
  height: number;
  duration_sec?: number;
}

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN_PATH || "./tools/whisper.cpp/main";
const WHISPER_MODEL = process.env.WHISPER_MODEL_PATH || "./tools/models/ggml-base.bin";
const PEXELS_KEY = process.env.PEXELS_API_KEY || "";
const MINIMAX_KEY = process.env.MINIMAX_API_KEY || "";

@Injectable()
export class PipelineService {
  constructor(@Inject(forwardRef(() => ProjectsService)) private projects: ProjectsService) {}

  async run(projectId: string, onProgress: (p: any) => void) {
    try {
      await this.projects.update(projectId, { status: "generating" });

      const project = await this.projects.findOne(projectId);
      const uploadDir = this.projects.getUploadDir(projectId);

      // Step 1: Convert audio to WAV 16kHz mono for whisper
      onProgress({ step: "audio", message: "Converting audio..." });
      const wavPath = path.join(uploadDir, "audio.wav");
      try {
        execSync(`"${FFMPEG}" -i "${project.audioPath}" -ar 16000 -ac 1 -y "${wavPath}"`, {
          timeout: 120000,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (e) {
        console.error("FFmpeg conversion error:", (e as any).stderr?.toString?.());
        // If conversion fails, copy raw file and hope whisper can handle it
        fs.copyFileSync(project.audioPath, wavPath);
      }

      // Get duration via ffprobe
      let duration = 60;
      try {
        const probe = execSync(`"${FFMPEG}" -i "${wavPath}" 2>&1 || true`, { encoding: "utf-8" });
        const m = probe.match(/Duration:\s*(\d+):(\d+):(\d+)\.(\d+)/);
        if (m) duration = parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseInt(m[3]) + parseInt(m[4]) / 100;
      } catch {}
      console.log(`Audio duration: ${duration}s`);

      // Step 2: Whisper transcription — MUST succeed, no fake fallback
      onProgress({ step: "transcribe", message: "Transcribing audio with Whisper..." });
      const allWords = await this.transcribeWithWhisper(wavPath, uploadDir);

      // Step 3: Split words into segments by speech pauses and sentence endings
      const segments = this.splitIntoSegments(allWords);
      console.log(`Split into ${segments.length} segments from ${allWords.length} words`);

      // Step 4: Extract per-segment search keywords with MiniMax
      onProgress({ step: "keywords", message: "Extracting visual keywords..." });
      const keywords = await this.extractKeywords(segments);

      // Step 5: Search Pexels for each segment
      onProgress({ step: "media", message: "Searching stock footage..." });
      const mediaMap = new Map<number, PexelsClip[]>();
      for (let i = 0; i < segments.length; i++) {
        onProgress({
          step: "media",
          message: `Searching clip ${i + 1}/${segments.length}: "${keywords[i]}"`,
          progress: Math.round((i / segments.length) * 100),
        });
        const clips = await this.searchPexels(keywords[i], segments[i].end - segments[i].start, uploadDir);
        mediaMap.set(i, clips);
      }

      // Step 6: Build timeline JSON
      onProgress({ step: "build", message: "Building timeline..." });
      const timeline = this.buildTimeline(projectId, segments, keywords, mediaMap, duration, uploadDir);

      // Step 7: Save
      await this.projects.saveTimeline(projectId, timeline);
      await this.projects.update(projectId, { status: "ready" });

      onProgress({ step: "done", message: "Ready to edit!" });
    } catch (err) {
      console.error("Pipeline error:", err);
      await this.projects.update(projectId, { status: "error", error: (err as Error).message });
      onProgress({ step: "error", message: (err as Error).message });
    }
  }

  // ─── Whisper Transcription (MUST succeed) ──────────────

  private async transcribeWithWhisper(wavPath: string, outputDir: string): Promise<WhisperWord[]> {
    // Verify whisper binary and model exist
    if (!fs.existsSync(WHISPER_BIN)) {
      throw new Error(`Whisper binary not found at ${WHISPER_BIN}. Cannot transcribe.`);
    }
    if (!fs.existsSync(WHISPER_MODEL)) {
      throw new Error(`Whisper model not found at ${WHISPER_MODEL}. Cannot transcribe.`);
    }

    const jsonPath = path.join(outputDir, "transcript.json");
    const outputPrefix = path.join(outputDir, "transcript");

    console.log(`Running whisper: bin=${WHISPER_BIN} model=${WHISPER_MODEL} wav=${wavPath}`);

    return new Promise((resolve, reject) => {
      const proc = spawn(WHISPER_BIN, ["-m", WHISPER_MODEL, "-f", wavPath, "--output-json-full", "-of", outputPrefix]);

      let stderr = "";

      proc.stderr.on("data", (data: Buffer) => {
        const text = data.toString();
        stderr += text;
        console.error("WHISPER STDERR:", text);
      });

      proc.stdout.on("data", (data: Buffer) => {
        console.log("WHISPER STDOUT:", data.toString());
      });

      proc.on("error", (err: Error) => {
        console.error("WHISPER SPAWN ERROR:", err);
        reject(new Error(`Failed to start whisper: ${err.message}`));
      });

      proc.on("close", (code: number | null) => {
        console.log(`Whisper exited with code ${code}`);
        if (code !== 0) {
          reject(new Error(`Whisper failed (code ${code}): ${stderr.slice(-500)}`));
          return;
        }

        if (!fs.existsSync(jsonPath)) {
          reject(new Error(`Whisper did not produce output file at ${jsonPath}`));
          return;
        }

        try {
          const rawContent = fs.readFileSync(jsonPath, "utf-8");
          console.log("WHISPER RAW OUTPUT:", rawContent.substring(0, 500));

          const raw = JSON.parse(rawContent);
          const allWords: WhisperWord[] = [];

          for (const seg of raw.transcription || []) {
            for (const tok of seg.tokens || []) {
              const word = tok.text?.trim();
              if (!word) continue;
              // Skip special tokens like [_BEG_], [_TT_536], etc.
              if (word.startsWith("[") && word.endsWith("]")) continue;
              if (tok.id >= 50000) continue;
              // offsets are in milliseconds in --output-json-full format
              const fromMs = tok.offsets?.from ?? 0;
              const toMs = tok.offsets?.to ?? 0;
              allWords.push({
                word,
                t: fromMs / 1000,
                end: toMs / 1000,
              });
            }
          }

          if (allWords.length === 0) {
            reject(new Error("Whisper produced empty transcript — no words detected"));
            return;
          }

          console.log(
            `Whisper transcribed ${allWords.length} words, first: "${allWords[0].word}" at ${allWords[0].t}s`,
          );
          resolve(allWords);
        } catch (e) {
          reject(new Error(`Failed to parse whisper JSON: ${(e as Error).message}`));
        }
      });
    });
  }

  // ─── Segment Splitter (by pauses + sentence boundaries) ─

  private splitIntoSegments(words: WhisperWord[]): WhisperSegment[] {
    if (words.length === 0) return [];

    const segments: WhisperSegment[] = [];
    let currentWords: WhisperWord[] = [words[0]];

    for (let i = 1; i < words.length; i++) {
      const prev = words[i - 1];
      const curr = words[i];
      const gap = curr.t - prev.end;
      const prevEndsWithPunctuation = /[.!?]$/.test(prev.word);
      const currentDuration = curr.end - currentWords[0].t;

      // Split if: large gap OR sentence end with enough words OR segment too long (>8s)
      if (gap > 0.5 || (prevEndsWithPunctuation && currentWords.length >= 3) || currentDuration > 8) {
        const text = currentWords.map((w) => w.word).join(" ");
        segments.push({
          text,
          words: [...currentWords],
          start: currentWords[0].t,
          end: currentWords[currentWords.length - 1].end,
        });
        currentWords = [curr];
      } else {
        currentWords.push(curr);
      }
    }

    // Flush last segment
    if (currentWords.length > 0) {
      const text = currentWords.map((w) => w.word).join(" ");
      segments.push({
        text,
        words: [...currentWords],
        start: currentWords[0].t,
        end: currentWords[currentWords.length - 1].end,
      });
    }

    // Merge very short segments (<1s) into neighbors
    const merged: WhisperSegment[] = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.end - seg.start < 1 && merged.length > 0) {
        const prev = merged[merged.length - 1];
        prev.text += " " + seg.text;
        prev.words = [...prev.words, ...seg.words];
        prev.end = seg.end;
      } else {
        merged.push(seg);
      }
    }

    // Log each segment
    merged.forEach((seg, i) => {
      console.log(`seg ${i}: ${seg.start.toFixed(2)}s → ${seg.end.toFixed(2)}s | "${seg.text}"`);
    });

    return merged;
  }

  // ─── Keyword Extraction (MiniMax — per-segment visual query) ─

  private async extractKeywords(segments: WhisperSegment[]): Promise<string[]> {
    if (!MINIMAX_KEY) {
      // Fallback: extract meaningful words from the text
      return segments.map(
        (s) =>
          s.text
            .replace(/[^a-zA-Z\s]/g, "")
            .split(" ")
            .filter((w) => w.length > 3)
            .slice(0, 3)
            .join(" ") || "abstract background",
      );
    }

    const keywords: string[] = [];
    for (let i = 0; i < segments.length; i++) {
      const context = segments
        .slice(Math.max(0, i - 1), i + 2)
        .map((s) => s.text)
        .join(" ");
      try {
        const res = await fetch("https://api.minimaxi.chat/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${MINIMAX_KEY}` },
          body: JSON.stringify({
            model: "MiniMax-M2.7",
            messages: [
              {
                role: "system",
                content:
                  "You are a Pexels stock footage search query generator. You return ONLY a 3-5 word search query. No explanation, no thinking, no XML tags, no quotes. Just the search words.",
              },
              {
                role: "user",
                content: `What Pexels video search query (3-5 words) would visually match this speech segment?\n\nSegment: "${segments[i].text}"\nContext: "${context}"\n\nReturn ONLY the search query words:`,
              },
            ],
            max_tokens: 20,
            temperature: 0.2,
          }),
        });
        const data = await res.json();

        // Extract only text content, strip any XML tags or thinking blocks
        let query = data.choices?.[0]?.message?.content?.trim() || "";

        // Remove <think>...</think> tags and any XML-like tags
        query = query.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
        query = query.replace(/<[^>]+>/g, "").trim();
        // Remove surrounding quotes
        query = query.replace(/^["']|["']$/g, "").trim();

        // Validate: must be 3-50 chars, no XML leftovers
        if (!query || query.length < 3 || query.length > 50 || query.includes("<")) {
          console.warn(`Invalid keyword response for segment ${i}: "${query}", falling back`);
          query =
            segments[i].text
              .replace(/[^a-zA-Z\s]/g, "")
              .split(" ")
              .filter((w) => w.length > 3)
              .slice(0, 3)
              .join(" ") || "abstract background";
        }

        console.log(`KEYWORD for segment: "${segments[i].text.slice(0, 40)}" → "${query}"`);
        keywords.push(query);
      } catch (e) {
        console.error(`Keyword extraction error for segment ${i}:`, e);
        keywords.push(
          segments[i].text
            .replace(/[^a-zA-Z\s]/g, "")
            .split(" ")
            .filter((w) => w.length > 3)
            .slice(0, 3)
            .join(" ") || "abstract background",
        );
      }
    }
    return keywords;
  }

  // ─── Pexels Search + Download ─────────────────────────

  private async searchPexels(query: string, duration: number, outputDir: string): Promise<PexelsClip[]> {
    if (!PEXELS_KEY) {
      console.warn("No PEXELS_API_KEY — cannot search stock footage");
      return [];
    }

    const clipsDir = path.join(outputDir, "clips");
    fs.mkdirSync(clipsDir, { recursive: true });

    try {
      // Try video search first — prefer videos over images for better sync
      const videoRes = await fetch(
        `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=5&size=medium`,
        { headers: { Authorization: PEXELS_KEY } },
      );
      const videoData = await videoRes.json();

      const clips: PexelsClip[] = [];
      // Sort videos by how close their duration is to what we need
      const sortedVideos = (videoData.videos || [])
        .filter((v: any) => v.video_files?.length > 0)
        .sort((a: any, b: any) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration));

      for (const v of sortedVideos.slice(0, 4)) {
        const file = v.video_files?.find((f: any) => f.quality === "hd" || f.quality === "sd") || v.video_files?.[0];
        if (!file?.link) continue;

        const localPath = path.join(clipsDir, `pexels_${v.id}.mp4`);
        if (!fs.existsSync(localPath)) {
          try {
            const dlRes = await fetch(file.link);
            const buffer = Buffer.from(await dlRes.arrayBuffer());
            fs.writeFileSync(localPath, buffer);
            console.log(`Downloaded video: pexels_${v.id}.mp4 (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
          } catch (e) {
            console.error(`Failed to download video pexels_${v.id}:`, e);
            continue;
          }
        }

        clips.push({
          asset_id: `pexels_${v.id}`,
          url: file.link,
          local_path: localPath,
          thumbnail_url: v.image || "",
          type: "video",
          pexels_id: v.id,
          width: v.width,
          height: v.height,
          duration_sec: v.duration,
        });
      }

      // If no videos found, search photos as fallback
      if (clips.length === 0) {
        console.log(`No videos for "${query}", trying photos...`);
        const photoRes = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=3`, {
          headers: { Authorization: PEXELS_KEY },
        });
        const photoData = await photoRes.json();

        for (const p of (photoData.photos || []).slice(0, 3)) {
          const imgUrl = p.src?.large || p.src?.medium || p.src?.original;
          if (!imgUrl) continue;

          const localPath = path.join(clipsDir, `pexels_photo_${p.id}.jpg`);
          if (!fs.existsSync(localPath)) {
            try {
              const dlRes = await fetch(imgUrl);
              const buffer = Buffer.from(await dlRes.arrayBuffer());
              fs.writeFileSync(localPath, buffer);
              console.log(`Downloaded photo: pexels_photo_${p.id}.jpg`);
            } catch (e) {
              console.error(`Failed to download photo pexels_photo_${p.id}:`, e);
              continue;
            }
          }

          clips.push({
            asset_id: `pexels_photo_${p.id}`,
            url: imgUrl,
            local_path: localPath,
            thumbnail_url: p.src?.medium || imgUrl,
            type: "image",
            pexels_id: p.id,
            width: p.width,
            height: p.height,
          });
        }
      }

      console.log(`Pexels search "${query}": found ${clips.length} clips`);
      return clips;
    } catch (e) {
      console.error(`Pexels search failed for "${query}":`, e);
      return [];
    }
  }

  // ─── Timeline Builder ─────────────────────────────────

  private buildTimeline(
    projectId: string,
    segments: WhisperSegment[],
    keywords: string[],
    mediaMap: Map<number, PexelsClip[]>,
    duration: number,
    uploadDir: string,
  ): any {
    const timelineSegments = segments.map((seg, i) => {
      const clips = mediaMap.get(i) || [];
      const best = clips[0] || null;
      const alts = clips.slice(1);

      return {
        id: uuid(),
        index: i,
        start_sec: seg.start,
        end_sec: seg.end,
        duration_sec: seg.end - seg.start,

        transcript: {
          text: seg.text,
          words: seg.words,
        },

        clip: {
          source: best ? "pexels" : "none",
          asset_id: best?.asset_id || "",
          url: best?.url || "",
          local_path: best?.local_path || "",
          thumbnail_url: best?.thumbnail_url || "",
          type: best?.type || "image",
          trim_start_sec: 0,
          trim_end_sec: seg.end - seg.start,
          search_query: keywords[i],
          pexels_id: best?.pexels_id || 0,
          search_alternatives: alts.map((a) => ({
            asset_id: a.asset_id,
            local_path: a.local_path,
            thumbnail_url: a.thumbnail_url,
            type: a.type,
            pexels_id: a.pexels_id,
          })),
        },

        ken_burns: {
          enabled: best?.type === "image",
          zoom_from: 1.0,
          zoom_to: 1.08,
          direction: "center",
        },

        transition_in: {
          type: i === 0 ? "none" : "fade",
          duration_ms: 300,
        },

        caption: {
          enabled: true,
          mode: "word-by-word" as const,
          style_override: {},
        },

        overlays: this.generateTextOverlays(seg),
        music: null,
        edit_history: [],
      };
    });

    return {
      project_id: projectId,
      version: 1,
      created_at: new Date().toISOString(),
      audio: {
        url: path.join(uploadDir, "audio.wav"),
        duration_sec: duration,
        sample_rate: 16000,
        normalized: true,
      },
      output: {
        resolution: "1920x1080",
        fps: 30,
        format: "mp4",
        codec: "libx264",
      },
      global_style: {
        caption_font: "Inter",
        caption_color: "#FFFFFF",
        caption_size: 48,
        caption_position: "bottom-center",
        caption_bg: "rgba(0,0,0,0.5)",
        default_transition: "fade",
        transition_duration_ms: 300,
      },
      segments: timelineSegments,
    };
  }

  // ─── Text Overlay Generator ─────────────────────────

  private generateTextOverlays(seg: WhisperSegment): any[] {
    if (!seg.words || seg.words.length === 0) return [];

    const overlays: any[] = [];
    // Find key concept words/phrases that deserve a text overlay
    // Pattern: "because of X", "not because of X", "X and Y" for emphasis
    const text = seg.text;

    // Match emphasis patterns: "because of <concept>", "not because of <concept>"
    const emphasisPatterns = [
      /(?:because\s+of|not\s+because\s+of|due\s+to|thanks\s+to|about|of)\s+([a-zA-Z]+(?:\s+(?:and|or)\s+[a-zA-Z]+)?)/gi,
      /(?:like|such\s+as|for\s+example|for\s+instance)\s+([a-zA-Z]+(?:[,\s]+(?:and|or)?\s*[a-zA-Z]+)*)/gi,
    ];

    for (const pattern of emphasisPatterns) {
      let match;
      while ((match = pattern.exec(text)) !== null) {
        const concept = match[1].trim();
        if (concept.length < 3) continue;

        // Find the word timestamps for this concept
        const conceptWords = concept.toLowerCase().split(/\s+/);
        for (let wi = 0; wi < seg.words.length; wi++) {
          if (seg.words[wi].word.toLowerCase().replace(/[^a-z]/g, "") === conceptWords[0].replace(/[^a-z]/g, "")) {
            const startTime = seg.words[wi].t;
            const endIdx = Math.min(wi + conceptWords.length - 1, seg.words.length - 1);
            const endTime = seg.words[endIdx].end;

            overlays.push({
              id: uuid(),
              type: "text",
              text: concept.toUpperCase(),
              start_sec: startTime,
              end_sec: Math.max(endTime, startTime + 1.5),
              position: "center",
              style: {
                fontSize: 64,
                fontWeight: "bold",
                color: "#FFFFFF",
                background: "rgba(0,0,0,0.7)",
                padding: "12px 24px",
                borderRadius: "8px",
                animation: "scale-in",
              },
            });
            break;
          }
        }
      }
    }

    return overlays;
  }
}
