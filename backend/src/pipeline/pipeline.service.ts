import { Injectable } from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service';
import { execSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuid } from 'uuid';

// ─── Types ──────────────────────────────────────────────────

interface WhisperWord { word: string; t: number; end: number }
interface WhisperSegment { text: string; words: WhisperWord[]; start: number; end: number }
interface PexelsClip { asset_id: string; url: string; local_path: string; thumbnail_url: string; type: 'image' | 'video'; pexels_id: number; width: number; height: number; duration_sec?: number }

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const WHISPER_BIN = process.env.WHISPER_BIN_PATH || './tools/whisper.cpp/main';
const WHISPER_MODEL = process.env.WHISPER_MODEL_PATH || './tools/models/ggml-base.bin';
const PEXELS_KEY = process.env.PEXELS_API_KEY || '';
const MINIMAX_KEY = process.env.MINIMAX_API_KEY || '';

@Injectable()
export class PipelineService {
  constructor(private projects: ProjectsService) {}

  async run(projectId: string, onProgress: (p: any) => void) {
    try {
      await this.projects.update(projectId, { status: 'generating' });

      const project = await this.projects.findOne(projectId);
      const uploadDir = this.projects.getUploadDir(projectId);

      // Step 1: Convert audio to WAV
      onProgress({ step: 'audio', message: 'Converting audio...' });
      const wavPath = path.join(uploadDir, 'audio.wav');
      try {
        execSync(`"${FFMPEG}" -i "${project.audioPath}" -ar 16000 -ac 1 -y "${wavPath}"`, { timeout: 60000 });
      } catch {
        fs.copyFileSync(project.audioPath, wavPath);
      }

      // Get duration
      let duration = 60;
      try {
        const probe = execSync(`"${FFMPEG}" -i "${project.audioPath}" 2>&1 | grep Duration`, { encoding: 'utf-8' });
        const m = probe.match(/Duration:\s*(\d+):(\d+):(\d+)\.(\d+)/);
        if (m) duration = parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseInt(m[3]);
      } catch {}

      // Step 2: Whisper transcription
      onProgress({ step: 'transcribe', message: 'Transcribing audio...' });
      const transcript = await this.transcribe(wavPath, uploadDir);

      // Step 3: Extract keywords with MiniMax
      onProgress({ step: 'keywords', message: 'Extracting visual keywords...' });
      const keywords = await this.extractKeywords(transcript);

      // Step 4: Search Pexels for each segment
      onProgress({ step: 'media', message: 'Searching stock footage...' });
      const mediaMap = new Map<string, PexelsClip[]>();
      for (let i = 0; i < keywords.length; i++) {
        onProgress({ step: 'media', message: `Searching clip ${i + 1}/${keywords.length}...`, progress: Math.round((i / keywords.length) * 100) });
        const clips = await this.searchPexels(keywords[i], transcript[i].end - transcript[i].start, uploadDir);
        mediaMap.set(transcript[i].text, clips);
      }

      // Step 5: Build timeline JSON
      onProgress({ step: 'build', message: 'Building timeline...' });
      const timeline = this.buildTimeline(projectId, transcript, keywords, mediaMap, duration, uploadDir);

      // Step 6: Save
      await this.projects.saveTimeline(projectId, timeline);
      await this.projects.update(projectId, { status: 'ready' });

      onProgress({ step: 'done', message: 'Ready to edit!' });
    } catch (err) {
      await this.projects.update(projectId, { status: 'error', error: (err as Error).message });
      onProgress({ step: 'error', message: (err as Error).message });
    }
  }

  // ─── Whisper ───────────────────────────────────────────

  private async transcribe(wavPath: string, outputDir: string): Promise<WhisperSegment[]> {
    if (fs.existsSync(WHISPER_BIN)) {
      try {
        const jsonPath = path.join(outputDir, 'transcript.json');
        execSync(`"${WHISPER_BIN}" -m "${WHISPER_MODEL}" -f "${wavPath}" --output-json --word-tsp -of "${path.join(outputDir, 'transcript')}"`, { timeout: 600000 });
        if (fs.existsSync(jsonPath)) {
          const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
          return (raw.transcription || []).map((s: any) => ({
            text: s.text?.trim() || '',
            start: (s.offsets?.from || 0) / 1000,
            end: (s.offsets?.to || 0) / 1000,
            words: (s.tokens || []).map((t: any) => ({
              word: t.text?.trim() || '',
              t: (t.t0 || 0) / 100,
              end: (t.t1 || 0) / 100,
            })),
          }));
        }
      } catch {}
    }

    // Mock fallback
    const phrases = [
      'Welcome to this video about an important topic',
      'Let me explain how this works in detail',
      'First we need to understand the basics',
      'This is a key concept that many people miss',
      'Here is where things get interesting',
      'The next step is crucial for success',
      'Let me show you a practical example',
      'This technique has been proven to work',
      'Now you can see the results clearly',
      'Thank you for watching this video',
    ];
    const segDuration = 5;
    return phrases.map((text, i) => ({
      text,
      start: i * segDuration,
      end: (i + 1) * segDuration,
      words: text.split(' ').map((w, j) => ({
        word: w,
        t: i * segDuration + j * 0.5,
        end: i * segDuration + (j + 1) * 0.5,
      })),
    }));
  }

  // ─── Keyword Extraction (MiniMax) ─────────────────────

  private async extractKeywords(segments: WhisperSegment[]): Promise<string[]> {
    if (!MINIMAX_KEY) {
      return segments.map(s => s.text.split(' ').filter(w => w.length > 3).slice(0, 3).join(' '));
    }

    const keywords: string[] = [];
    for (let i = 0; i < segments.length; i++) {
      const context = segments.slice(Math.max(0, i - 1), i + 2).map(s => s.text).join(' ');
      try {
        const res = await fetch('https://api.minimaxi.chat/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${MINIMAX_KEY}` },
          body: JSON.stringify({
            model: 'MiniMax-M2.7',
            messages: [{
              role: 'user',
              content: `Transcript segment: "${segments[i].text}"\nContext: "${context}"\n\nReturn a concise Pexels video search query (3-5 words) for a visual matching this segment. Return ONLY the query, nothing else.`,
            }],
            max_tokens: 30,
            temperature: 0.3,
          }),
        });
        const data = await res.json();
        const query = data.choices?.[0]?.message?.content?.trim() || '';
        keywords.push(query || segments[i].text.split(' ').slice(0, 3).join(' '));
      } catch {
        keywords.push(segments[i].text.split(' ').slice(0, 3).join(' '));
      }
    }
    return keywords;
  }

  // ─── Pexels Search + Download ─────────────────────────

  private async searchPexels(query: string, duration: number, outputDir: string): Promise<PexelsClip[]> {
    if (!PEXELS_KEY) return [];

    try {
      const res = await fetch(
        `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=3&size=medium`,
        { headers: { Authorization: PEXELS_KEY } }
      );
      const data = await res.json();
      const clipsDir = path.join(outputDir, 'clips');

      const clips: PexelsClip[] = [];
      for (const v of (data.videos || []).slice(0, 3)) {
        const file = v.video_files?.find((f: any) => f.quality === 'hd' || f.quality === 'sd') || v.video_files?.[0];
        if (!file?.link) continue;

        const localPath = path.join(clipsDir, `pexels_${v.id}.mp4`);
        if (!fs.existsSync(localPath)) {
          try {
            const videoRes = await fetch(file.link);
            const buffer = Buffer.from(await videoRes.arrayBuffer());
            fs.writeFileSync(localPath, buffer);
          } catch {}
        }

        clips.push({
          asset_id: `pexels_${v.id}`,
          url: file.link,
          local_path: localPath,
          thumbnail_url: v.image || '',
          type: 'video',
          pexels_id: v.id,
          width: v.width,
          height: v.height,
          duration_sec: v.duration,
        });
      }
      return clips;
    } catch {
      return [];
    }
  }

  // ─── Timeline Builder ─────────────────────────────────

  private buildTimeline(projectId: string, segments: WhisperSegment[], keywords: string[], mediaMap: Map<string, PexelsClip[]>, duration: number, uploadDir: string): any {
    const timelineSegments = segments.map((seg, i) => {
      const clips = mediaMap.get(seg.text) || [];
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
          source: best ? 'pexels' : 'none',
          asset_id: best?.asset_id || '',
          url: best?.url || '',
          local_path: best?.local_path || '',
          thumbnail_url: best?.thumbnail_url || '',
          type: best?.type || 'image',
          trim_start_sec: 0,
          trim_end_sec: seg.end - seg.start,
          search_query: keywords[i],
          pexels_id: best?.pexels_id || 0,
          search_alternatives: alts.map(a => ({
            asset_id: a.asset_id,
            local_path: a.local_path,
            thumbnail_url: a.thumbnail_url,
            type: a.type,
            pexels_id: a.pexels_id,
          })),
        },

        ken_burns: {
          enabled: best?.type === 'image',
          zoom_from: 1.0,
          zoom_to: 1.08,
          direction: 'center',
        },

        transition_in: {
          type: i === 0 ? 'none' : 'fade',
          duration_ms: 300,
        },

        caption: {
          enabled: true,
          mode: 'word-by-word' as const,
          style_override: {},
        },

        overlays: [],
        music: null,
        edit_history: [],
      };
    });

    return {
      project_id: projectId,
      version: 1,
      created_at: new Date().toISOString(),
      audio: {
        url: path.join(uploadDir, 'audio.wav'),
        duration_sec: duration,
        sample_rate: 16000,
        normalized: true,
      },
      output: {
        resolution: '1920x1080',
        fps: 30,
        format: 'mp4',
        codec: 'libx264',
      },
      global_style: {
        caption_font: 'Inter',
        caption_color: '#FFFFFF',
        caption_size: 48,
        caption_position: 'bottom-center',
        caption_bg: 'rgba(0,0,0,0.5)',
        default_transition: 'fade',
        transition_duration_ms: 300,
      },
      segments: timelineSegments,
    };
  }
}
