import { Injectable, Inject, forwardRef } from "@nestjs/common";
import { ProjectsService } from "../projects/projects.service";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

@Injectable()
export class RendererService {
  constructor(@Inject(forwardRef(() => ProjectsService)) private projects: ProjectsService) {}

  async renderFull(projectId: string, resolution: string, onProgress: (p: number) => void) {
    const timeline = await this.projects.getTimeline(projectId);
    if (!timeline) throw new Error("No timeline");

    await this.projects.update(projectId, { status: "rendering" });

    const uploadDir = this.projects.getUploadDir(projectId);
    const [w, h] = resolution.split("x").map(Number);
    const outputPath = path.join(uploadDir, `output_v${timeline.version}_${Date.now()}.mp4`);

    // Build inputs and filter
    const inputs: string[] = [];
    const filters: string[] = [];
    let inputIdx = 0;

    for (let i = 0; i < timeline.segments.length; i++) {
      const seg = timeline.segments[i];
      const dur = seg.duration_sec;
      const clipLabel = `v${i}`;
      const captionLabel = `c${i}`;

      if (!seg.clip.local_path || !fs.existsSync(seg.clip.local_path)) {
        // Create black placeholder
        inputs.push("-f", "lavfi", "-t", String(dur), "-i", `color=c=black:s=${w}x${h}:r=30`);
      } else if (seg.clip.type === "video") {
        inputs.push("-i", seg.clip.local_path);
      } else {
        inputs.push("-loop", "1", "-t", String(dur), "-i", seg.clip.local_path);
      }

      // Scale + fit mode
      const fitMode = seg.effects?.fit || "contain";
      let scaleFilter: string;
      if (fitMode === "cover") {
        scaleFilter = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`;
      } else if (fitMode === "fill") {
        scaleFilter = `scale=${w}:${h}`;
      } else {
        scaleFilter = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
      }
      let filter = `[${inputIdx}:v]${scaleFilter},setsar=1`;

      // Clip speed
      if (seg.clip?.speed && seg.clip.speed !== 1) {
        filter += `,setpts=${(1 / seg.clip.speed).toFixed(4)}*PTS`;
      }

      // Ken Burns (images)
      if (seg.ken_burns?.enabled && seg.clip.type === "image") {
        const frames = Math.ceil(dur * (timeline.output?.fps || 30));
        const zoomFrom = seg.ken_burns.zoom_from || 1;
        const zoomTo = seg.ken_burns.zoom_to || 1.08;
        const zoomStep = ((zoomTo - zoomFrom) / frames).toFixed(8);
        filter += `,zoompan=z='min(${zoomFrom}+on*${zoomStep},${zoomTo})':d=${frames}:s=${w}x${h}:fps=${timeline.output?.fps || 30}`;
      }

      // Effects: brightness, contrast, saturation
      const eff = seg.effects || {};
      const eqParts: string[] = [];
      if (eff.brightness != null && eff.brightness !== 100)
        eqParts.push(`brightness=${((eff.brightness - 100) / 100).toFixed(2)}`);
      if (eff.contrast != null && eff.contrast !== 100) eqParts.push(`contrast=${(eff.contrast / 100).toFixed(2)}`);
      if (eff.saturation != null && eff.saturation !== 100)
        eqParts.push(`saturation=${(eff.saturation / 100).toFixed(2)}`);
      if (eqParts.length > 0) filter += `,eq=${eqParts.join(":")}`;

      // Blur
      if (eff.blur && eff.blur > 0) {
        const sigma = Math.round(eff.blur * 2);
        filter += `,gblur=sigma=${sigma}`;
      }

      // Opacity (via colorchannelmixer alpha)
      if (eff.opacity != null && eff.opacity < 100) {
        filter += `,format=rgba,colorchannelmixer=aa=${(eff.opacity / 100).toFixed(2)}`;
      }

      // Fade transition
      if (seg.transition_in?.type === "fade") {
        const fadeDur = (seg.transition_in.duration_ms || 300) / 1000;
        filter += `,fade=t=in:st=0:d=${fadeDur}`;
      }

      filter += `[${clipLabel}]`;
      filters.push(filter);

      // Caption overlay
      if (seg.caption?.enabled && seg.transcript?.words?.length > 0) {
        const style = { ...timeline.global_style, ...(seg.caption.style_override || {}) };
        const color = style.caption_color || "#FFFFFF";
        const size = style.caption_size || 48;
        const bg = style.caption_bg || "rgba(0,0,0,0.5)";

        if (seg.caption.mode === "word-by-word") {
          // Chain drawtext for each word
          let prevLabel = clipLabel;
          seg.transcript.words.forEach((word: any, wi: number) => {
            const wordLabel = wi === seg.transcript.words.length - 1 ? captionLabel : `w${i}_${wi}`;
            const wordStart = word.t - seg.start_sec;
            const wordEnd = word.end - seg.start_sec;
            const escaped = word.word.replace(/'/g, "'\\''").replace(/:/g, "\\:");
            filters.push(
              `[${prevLabel}]drawtext=text='${escaped}':fontsize=${size}:fontcolor=${color}:x=(w-text_w)/2:y=h*0.85:box=1:boxcolor=${bg}:boxborderw=8:enable='between(t,${wordStart.toFixed(2)},${wordEnd.toFixed(2)})'[${wordLabel}]`,
            );
            prevLabel = wordLabel;
          });
        } else {
          // Full line caption
          const escaped = seg.transcript.text.replace(/'/g, "'\\''").replace(/:/g, "\\:");
          const capStart = 0.3;
          const capEnd = dur - 0.3;
          filters.push(
            `[${clipLabel}]drawtext=text='${escaped}':fontsize=${size}:fontcolor=${color}:x=(w-text_w)/2:y=h*0.85:box=1:boxcolor=${bg}:boxborderw=8:enable='between(t,${capStart.toFixed(2)},${capEnd.toFixed(2)})'[${captionLabel}]`,
          );
        }
      }

      // Overlays
      if (seg.overlays?.length > 0) {
        let prevLabel = seg.caption?.enabled ? captionLabel : clipLabel;
        seg.overlays.forEach((ov: any, oi: number) => {
          const ovLabel = oi === seg.overlays.length - 1 && !seg.caption?.enabled ? `o${i}` : `ov${i}_${oi}`;
          const escaped = ov.content.replace(/'/g, "'\\''").replace(/:/g, "\\:");
          filters.push(
            `[${prevLabel}]drawtext=text='${escaped}':fontsize=${ov.font_size || 36}:fontcolor=${ov.color || "#FFFFFF"}:x=${ov.position_x || "50%"}:y=${ov.position_y || "15%"}:enable='between(t,${(ov.appear_at_sec || 0).toFixed(2)},${(ov.disappear_at_sec || dur).toFixed(2)})'[${ovLabel}]`,
          );
          prevLabel = ovLabel;
        });
      }

      inputIdx++;
    }

    // Xfade concatenation
    if (timeline.segments.length > 1) {
      let lastLabel = this.getOutputLabel(timeline, 0, filters);
      for (let i = 1; i < timeline.segments.length; i++) {
        const currLabel = this.getOutputLabel(timeline, i, filters);
        const outLabel = `xf${i}`;
        const offset = (
          timeline.segments[i - 1].end_sec -
          (timeline.segments[i].transition_in?.duration_ms || 300) / 1000
        ).toFixed(2);
        const transTypeMap: Record<string, string> = {
          fade: "fade",
          dissolve: "fadeblack",
          "slide-left": "slideleft",
          "slide-right": "slideright",
          "wipe-left": "wipeleft",
          "wipe-right": "wiperight",
          zoom: "smoothup",
        };
        const transType = transTypeMap[timeline.segments[i].transition_in?.type] || "fade";
        filters.push(
          `[${lastLabel}][${currLabel}]xfade=transition=${transType}:duration=${((timeline.segments[i].transition_in?.duration_ms || 300) / 1000).toFixed(2)}:offset=${offset}[${outLabel}]`,
        );
        lastLabel = outLabel;
      }
      filters.push(`[${lastLabel}]null[vout]`);
    } else {
      const lbl = this.getOutputLabel(timeline, 0, filters);
      filters.push(`[${lbl}]null[vout]`);
    }

    // Audio input
    inputs.push("-i", timeline.audio.url);
    const audioIdx = inputIdx;

    // Build command
    const args: string[] = [];
    for (let i = 0; i < inputs.length; i += 2) {
      args.push(inputs[i], inputs[i + 1]);
    }
    args.push("-filter_complex", filters.join(";"));
    args.push("-map", "[vout]", "-map", `${audioIdx}:a`);
    args.push("-c:v", timeline.output?.codec || "libx264", "-preset", "medium", "-crf", "18");
    args.push("-c:a", "aac", "-b:a", "192k");
    args.push("-pix_fmt", "yuv420p", "-r", String(timeline.output?.fps || 30), "-shortest");
    args.push("-y", outputPath);

    await this.runFFmpeg(args, timeline.audio.duration_sec, onProgress);
    await this.projects.update(projectId, { status: "done" });
    return outputPath;
  }

  async renderSegment(projectId: string, segmentId: string, onProgress: (p: number) => void) {
    const timeline = await this.projects.getTimeline(projectId);
    const seg = timeline?.segments?.find((s: any) => s.id === segmentId);
    if (!seg) throw new Error("Segment not found");

    const uploadDir = this.projects.getUploadDir(projectId);
    const outputPath = path.join(uploadDir, "segments", `${segmentId}_v${timeline.version}.mp4`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const w = parseInt(timeline.output?.resolution?.split("x")?.[0] || "1920");
    const h = parseInt(timeline.output?.resolution?.split("x")?.[1] || "1080");
    const dur = seg.duration_sec;

    const args = [
      "-i",
      seg.clip.local_path,
      "-vf",
      `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`,
      "-t",
      String(dur),
      "-c:v",
      "libx264",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-an",
      "-y",
      outputPath,
    ];

    await this.runFFmpeg(args, dur, onProgress);
    return outputPath;
  }

  private getOutputLabel(timeline: any, segIndex: number, filters: string[]): string {
    const seg = timeline.segments[segIndex];
    if (seg.overlays?.length > 0) return `ov${segIndex}_${seg.overlays.length - 1}`;
    if (seg.caption?.enabled) return `c${segIndex}`;
    return `v${segIndex}`;
  }

  private runFFmpeg(args: string[], totalDuration: number, onProgress: (p: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn(FFMPEG, args, { stdio: ["pipe", "pipe", "pipe"] });
      let stderr = "";

      proc.stderr.on("data", (data) => {
        stderr += data.toString();
        const m = stderr.match(/time=(\d+):(\d+):(\d+)\.(\d+)/g);
        if (m) {
          const last = m[m.length - 1];
          const parts = last.match(/(\d+):(\d+):(\d+)\.(\d+)/);
          if (parts) {
            const sec = parseInt(parts[1]) * 3600 + parseInt(parts[2]) * 60 + parseInt(parts[3]);
            onProgress(Math.min(100, Math.round((sec / totalDuration) * 100)));
          }
        }
      });

      proc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-500)}`));
      });
    });
  }
}
