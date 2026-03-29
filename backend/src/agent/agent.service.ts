import { Injectable, Inject, forwardRef } from "@nestjs/common";
import { ProjectsService } from "../projects/projects.service";
import { AGENT_TOOLS } from "./tools/definitions";
import * as fs from "fs";
import * as path from "path";

const MINIMAX_KEY = process.env.MINIMAX_API_KEY || "";

const SYSTEM_PROMPT = `You are a video editing agent. You have access to tools to modify a video timeline. Always modify the minimum necessary. Current timeline JSON is provided with each message.`;

@Injectable()
export class AgentService {
  constructor(@Inject(forwardRef(() => ProjectsService)) private projects: ProjectsService) {}

  async processMessage(projectId: string, userMessage: string) {
    const timeline = await this.projects.getTimeline(projectId);
    if (!timeline) throw new Error("No timeline found");

    await this.projects.saveAgentLog(projectId, "user", userMessage);

    if (!MINIMAX_KEY) {
      const msg = "MINIMAX_API_KEY not configured. Add it to .env to enable AI editing.";
      await this.projects.saveAgentLog(projectId, "assistant", msg);
      return { message: msg, timeline };
    }

    // Build timeline context (compact)
    const context = this.buildContext(timeline);

    try {
      const res = await fetch("https://api.minimaxi.chat/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${MINIMAX_KEY}` },
        body: JSON.stringify({
          model: "MiniMax-M2.7",
          messages: [
            { role: "system", content: SYSTEM_PROMPT + "\n\nTimeline:\n" + context },
            { role: "user", content: userMessage },
          ],
          tools: AGENT_TOOLS.map((t) => ({ type: "function", function: t })),
          tool_choice: "auto",
          temperature: 0.2,
          max_tokens: 1000,
        }),
      });

      const data = await res.json();
      const choice = data.choices?.[0]?.message;
      if (!choice) throw new Error("No response from MiniMax");

      const toolCalls = choice.tool_calls || [];
      let updatedTimeline = JSON.parse(JSON.stringify(timeline));
      updatedTimeline.version = (updatedTimeline.version || 1) + 1;
      const executedCalls: any[] = [];

      for (const call of toolCalls) {
        const fn = call.function?.name;
        const args = JSON.parse(call.function?.arguments || "{}");
        updatedTimeline = this.executeTool(fn, args, updatedTimeline, userMessage);
        executedCalls.push({ tool: fn, params: args });
      }

      // If search needed for replace_clip
      for (const call of executedCalls) {
        if (call.tool === "replace_clip" && !call.params.use_alternative && call.params.search_query) {
          const clips = await this.searchAndDownload(call.params.search_query, 4, projectId);
          const seg = updatedTimeline.segments.find((s: any) => s.id === call.params.segment_id);
          if (seg && clips.length > 0) {
            seg.clip = {
              ...seg.clip,
              ...clips[0],
              search_query: call.params.search_query,
              search_alternatives: clips.slice(1),
            };
          }
        }
      }

      await this.projects.saveTimeline(projectId, updatedTimeline);
      await this.projects.saveAgentLog(
        projectId,
        "assistant",
        choice.content || `Applied ${toolCalls.length} change(s).`,
        executedCalls,
      );

      return {
        message: choice.content || `Done! Applied ${toolCalls.length} change(s).`,
        timeline: updatedTimeline,
        toolCalls: executedCalls,
      };
    } catch (err) {
      const msg = `Error: ${(err as Error).message}`;
      await this.projects.saveAgentLog(projectId, "assistant", msg);
      return { message: msg, timeline };
    }
  }

  private executeTool(name: string, params: any, timeline: any, userCommand: string): any {
    const t = JSON.parse(JSON.stringify(timeline));
    const seg = t.segments.find(
      (s: any) => s.id === params.segment_id || Math.abs(s.start_sec - this.parseTime(params.segment_id)) < 1.5,
    );

    switch (name) {
      case "replace_clip":
        if (params.use_alternative !== undefined && seg) {
          const alt = seg.clip.search_alternatives[params.use_alternative];
          if (alt) {
            seg.clip.asset_id = alt.asset_id;
            seg.clip.local_path = alt.local_path;
            seg.clip.thumbnail_url = alt.thumbnail_url;
            seg.clip.type = alt.type;
            seg.clip.pexels_id = alt.pexels_id;
          }
        }
        break;

      case "update_caption":
        if (seg) {
          if (params.mode) seg.caption.mode = params.mode;
          if (params.color) seg.caption.style_override.caption_color = params.color;
          if (params.size) seg.caption.style_override.caption_size = params.size;
          if (params.position) seg.caption.style_override.caption_position = params.position;
          if (params.bg) seg.caption.style_override.caption_bg = params.bg;
        } else if (!params.segment_id) {
          // Global
          if (params.color) t.global_style.caption_color = params.color;
          if (params.size) t.global_style.caption_size = params.size;
          if (params.position) t.global_style.caption_position = params.position;
          if (params.bg) t.global_style.caption_bg = params.bg;
          if (params.font) t.global_style.caption_font = params.font;
        }
        break;

      case "adjust_timing":
        if (seg) {
          const oldStart = seg.start_sec;
          const oldEnd = seg.end_sec;
          const dur = seg.duration_sec;
          if (params.new_start_sec !== undefined) {
            seg.start_sec = params.new_start_sec;
            seg.end_sec = seg.start_sec + dur;
          }
          if (params.new_end_sec !== undefined) {
            seg.end_sec = params.new_end_sec;
          }
          seg.clip.trim_start_sec = seg.start_sec;
          seg.clip.trim_end_sec = seg.end_sec;
          seg.duration_sec = seg.end_sec - seg.start_sec;
        }
        break;

      case "change_transition":
        if (seg) {
          seg.transition_in = { type: params.type, duration_ms: params.duration_ms || 300 };
        }
        break;

      case "add_overlay":
        if (seg) {
          seg.overlays.push({
            content: params.content,
            position_x: params.position_x || "50%",
            position_y: params.position_y || "15%",
            font_size: params.font_size || 36,
            color: params.color || "#FFFFFF",
            appear_at_sec: params.appear_at_sec || 0,
            disappear_at_sec: params.disappear_at_sec || seg.duration_sec,
          });
        }
        break;

      case "toggle_ken_burns":
        if (seg) {
          seg.ken_burns = {
            enabled: params.enabled,
            zoom_from: params.zoom_from || 1.0,
            zoom_to: params.zoom_to || 1.08,
            direction: params.direction || "center",
          };
        }
        break;

      case "split_segment":
        if (seg && params.at_time_sec > seg.start_sec && params.at_time_sec < seg.end_sec) {
          const splitAt = params.at_time_sec;
          const newSeg = JSON.parse(JSON.stringify(seg));
          newSeg.id = `seg_${Date.now()}_split`;
          newSeg.start_sec = splitAt;
          newSeg.duration_sec = seg.end_sec - splitAt;
          newSeg.end_sec = seg.end_sec;
          seg.end_sec = splitAt;
          seg.duration_sec = splitAt - seg.start_sec;
          // Split words between segments
          if (seg.transcript?.words) {
            newSeg.transcript = {
              ...newSeg.transcript,
              words: seg.transcript.words.filter((w: any) => w.t >= splitAt),
            };
            seg.transcript.words = seg.transcript.words.filter((w: any) => w.t < splitAt);
            seg.transcript.text = seg.transcript.words.map((w: any) => w.word).join(" ");
            newSeg.transcript.text = newSeg.transcript.words.map((w: any) => w.word).join(" ");
          }
          const idx = t.segments.indexOf(seg);
          t.segments.splice(idx + 1, 0, newSeg);
        }
        break;

      case "duplicate_segment":
        if (seg) {
          const dupe = JSON.parse(JSON.stringify(seg));
          dupe.id = `seg_${Date.now()}_dup`;
          const shift = seg.duration_sec;
          dupe.start_sec = seg.end_sec;
          dupe.end_sec = seg.end_sec + shift;
          const idx = t.segments.indexOf(seg);
          // Shift subsequent segments
          for (let j = idx + 1; j < t.segments.length; j++) {
            t.segments[j].start_sec += shift;
            t.segments[j].end_sec += shift;
          }
          t.segments.splice(idx + 1, 0, dupe);
        }
        break;

      case "delete_segment":
        if (seg) {
          const idx = t.segments.indexOf(seg);
          t.segments.splice(idx, 1);
        }
        break;

      case "apply_effect": {
        if (seg) {
          seg.effects = seg.effects || {};
          const presets: Record<string, any> = {
            normal: { brightness: 100, contrast: 100, saturation: 100 },
            warm: { brightness: 105, contrast: 105, saturation: 120 },
            cool: { brightness: 100, contrast: 110, saturation: 80 },
            vintage: { brightness: 90, contrast: 120, saturation: 70 },
            bw: { brightness: 100, contrast: 120, saturation: 0 },
            vivid: { brightness: 105, contrast: 115, saturation: 140 },
          };
          if (params.preset && presets[params.preset]) {
            Object.assign(seg.effects, presets[params.preset]);
          }
          if (params.brightness != null) seg.effects.brightness = params.brightness;
          if (params.contrast != null) seg.effects.contrast = params.contrast;
          if (params.saturation != null) seg.effects.saturation = params.saturation;
          if (params.blur != null) seg.effects.blur = params.blur;
          if (params.opacity != null) seg.effects.opacity = params.opacity;
        }
        break;
      }

      case "update_global_style":
        t.global_style = t.global_style || {};
        t.output = t.output || {};
        if (params.caption_font) t.global_style.caption_font = params.caption_font;
        if (params.caption_size) t.global_style.caption_size = params.caption_size;
        if (params.caption_color) t.global_style.caption_color = params.caption_color;
        if (params.caption_bg) t.global_style.caption_bg = params.caption_bg;
        if (params.caption_position) t.global_style.caption_position = params.caption_position;
        if (params.default_transition) t.global_style.default_transition = params.default_transition;
        if (params.transition_duration_ms) t.global_style.transition_duration_ms = params.transition_duration_ms;
        if (params.resolution) t.output.resolution = params.resolution;
        if (params.fps) t.output.fps = params.fps;
        break;

      case "remove_overlay":
        if (seg && seg.overlays && params.overlay_index != null) {
          seg.overlays.splice(params.overlay_index, 1);
        }
        break;
    }

    // Log edit
    if (seg) {
      seg.edit_history = seg.edit_history || [];
      seg.edit_history.push({
        version: t.version,
        tool: name,
        prompt: userCommand,
        timestamp: new Date().toISOString(),
      });
    }

    return t;
  }

  private async searchPexels(query: string): Promise<any[]> {
    if (!process.env.PEXELS_API_KEY) return [];
    try {
      const res = await fetch(
        `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=4&size=medium`,
        { headers: { Authorization: process.env.PEXELS_API_KEY } },
      );
      const data = await res.json();
      return data.videos || [];
    } catch {
      return [];
    }
  }

  private async searchAndDownload(query: string, count: number, projectId: string): Promise<any[]> {
    const videos = await this.searchPexels(query);
    const clipsDir = path.join(process.cwd(), "uploads", projectId, "clips");
    fs.mkdirSync(clipsDir, { recursive: true });

    const results = [];
    for (const v of videos.slice(0, count)) {
      const file = v.video_files?.find((f: any) => f.quality === "hd" || f.quality === "sd") || v.video_files?.[0];
      if (!file?.link) continue;
      const localPath = path.join(clipsDir, `pexels_${v.id}.mp4`);
      if (!fs.existsSync(localPath)) {
        try {
          const r = await fetch(file.link);
          fs.writeFileSync(localPath, Buffer.from(await r.arrayBuffer()));
        } catch {}
      }
      results.push({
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
    return results;
  }

  private parseTime(str: string): number {
    const m = str?.match?.(/^(\d+):(\d{2})$/);
    if (!m) return -1;
    return parseInt(m[1]) * 60 + parseInt(m[2]);
  }

  private buildContext(timeline: any): string {
    let ctx = `v${timeline.version} | ${timeline.output?.resolution} | ${timeline.segments?.length} segments\n`;
    for (const s of timeline.segments || []) {
      ctx += `[${s.start_sec}-${s.end_sec}s] ${s.id}: "${s.transcript?.text?.slice(0, 40)}..." clip=${s.clip?.type} alts=${s.clip?.search_alternatives?.length || 0} edits=${s.edit_history?.length || 0}\n`;
    }
    return ctx;
  }
}
