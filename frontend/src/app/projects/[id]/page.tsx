"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useEditorStore } from "@/stores/editor-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { api, getMediaUrl } from "@/lib/api";
import {
  Film,
  ArrowLeft,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Save,
  Download,
  ZoomIn,
  ZoomOut,
  MessageSquare,
  Loader2,
  Send,
  Bot,
  User,
  Trash2,
  Volume2,
  VolumeX,
  CheckCircle,
  Copy,
  Scissors,
  Undo2,
  Redo2,
  Magnet,
  Layers,
  Type,
  Image,
  Maximize2,
  ChevronDown,
  GripVertical,
  Palette,
  Clock,
  Sparkles,
  Settings,
  SplitSquareHorizontal,
  Merge,
  CopyPlus,
  Eye,
  EyeOff,
} from "lucide-react";

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 10);
  return `${m}:${sec.toString().padStart(2, "0")}.${ms}`;
}

function fmtShort(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

// ─── Main Editor Page ────────────────────────────────────

export default function EditorPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const {
    timeline,
    setTimeline,
    updateTimeline,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    selectedSegmentId,
    selectSegment,
    zoom,
    setZoom,
    agentMessages,
    addAgentMessage,
    playbackRate,
    setPlaybackRate,
    volume,
    setVolume,
    snapToGrid,
    toggleSnapToGrid,
    copySegment,
    pasteSegment,
    splitSegment,
    duplicateSegment,
    undo,
    redo,
  } = useEditorStore();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [renderProgress, setRenderProgress] = useState<number | null>(null);
  const [downloadReady, setDownloadReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rightPanel, setRightPanel] = useState<"properties" | "ai" | "style" | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);

  // Load project
  useEffect(() => {
    api
      .getProject(id)
      .then((p) => {
        if (p.timeline) setTimeline(p.timeline);
      })
      .catch(() => {
        toast.error("Failed to load project");
        router.push("/projects");
      })
      .finally(() => setLoading(false));
  }, [id]);

  // Sync audio playback rate and volume
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.volume = volume;
    }
  }, [playbackRate, volume]);

  // Sync currentTime from audio element every 50ms while playing
  useEffect(() => {
    if (!isPlaying) return;
    const iv = setInterval(() => {
      if (audioRef.current && !audioRef.current.paused) {
        setCurrentTime(audioRef.current.currentTime);
      }
    }, 50);
    return () => clearInterval(iv);
  }, [isPlaying]);

  // Auto-scroll chat
  useEffect(() => {
    chatRef.current?.scrollTo(0, chatRef.current.scrollHeight);
  }, [agentMessages]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return;

      if (e.key === " ") { e.preventDefault(); togglePlayback(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); seekTo(currentTime - (e.shiftKey ? 5 : 1)); }
      else if (e.key === "ArrowRight") { e.preventDefault(); seekTo(currentTime + (e.shiftKey ? 5 : 1)); }
      else if (e.key === "Home") { e.preventDefault(); seekTo(0); }
      else if (e.key === "End") { e.preventDefault(); seekTo(audioDuration); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "z" && e.shiftKey) { e.preventDefault(); redo(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "y") { e.preventDefault(); redo(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); handleSave(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "c" && selectedSeg) { e.preventDefault(); copySegment(selectedSeg); toast.success("Copied"); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "v") { e.preventDefault(); pasteSegment(currentTime); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "d" && selectedSegmentId) { e.preventDefault(); duplicateSegment(selectedSegmentId); toast.success("Duplicated"); }
      else if (e.key === "s" && !e.metaKey && !e.ctrlKey && selectedSegmentId) { splitSegment(selectedSegmentId, currentTime); toast.success("Split"); }
      else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedSegmentId) {
          updateTimeline((t: any) => ({
            ...t, version: t.version + 1,
            segments: t.segments.filter((s: any) => s.id !== selectedSegmentId),
          }));
          selectSegment(null);
        }
      }
      else if (e.key === "[") { setPlaybackRate(Math.max(0.25, playbackRate - 0.25)); }
      else if (e.key === "]") { setPlaybackRate(Math.min(4, playbackRate + 0.25)); }
      else if (e.key === "Escape") { selectSegment(null); setRightPanel(null); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [currentTime, isPlaying, selectedSegmentId, playbackRate]);

  // Toggle playback
  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.play().catch(() => toast.error("Audio playback failed"));
      setIsPlaying(true);
    }
  }, [isPlaying]);

  // Seek
  const seekTo = useCallback(
    (time: number) => {
      const d = timeline?.audio?.duration_sec || 60;
      const clamped = Math.max(0, Math.min(time, d));
      setCurrentTime(clamped);
      if (audioRef.current) audioRef.current.currentTime = clamped;
    },
    [timeline],
  );

  // Save timeline
  const handleSave = useCallback(async () => {
    if (!timeline) return;
    setSaving(true);
    try {
      await api.saveTimeline(id, timeline);
      toast.success("Saved");
    } catch {
      toast.error("Save failed");
    } finally {
      setSaving(false);
    }
  }, [timeline, id]);

  // Auto-save every 30s
  useEffect(() => {
    const iv = setInterval(handleSave, 30000);
    return () => clearInterval(iv);
  }, [handleSave]);

  // Export/Render
  const handleRender = useCallback(async () => {
    await handleSave();
    setRenderProgress(0);
    setDownloadReady(false);

    const es = api.sse(id);
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.type === "render") setRenderProgress(data.progress);
        if (data.type === "render-done") {
          es.close();
          setRenderProgress(null);
          setDownloadReady(true);
          toast.success("Export complete!");
        }
        if (data.type === "render-error") {
          es.close();
          setRenderProgress(null);
          toast.error(`Render failed: ${data.error}`);
        }
      } catch {}
    };

    await api.render(id);
    toast.info("Rendering started...");
  }, [id, handleSave]);

  const handleDownload = useCallback(() => {
    window.open(api.getDownloadUrl(id), "_blank");
  }, [id]);

  // AI Chat
  const handleAIChat = useCallback(async () => {
    if (!aiInput.trim() || aiLoading) return;
    const msg = aiInput.trim();
    setAiInput("");
    addAgentMessage({ role: "user", content: msg });
    setAiLoading(true);
    try {
      const res = await api.agentChat(id, msg);
      addAgentMessage({ role: "assistant", content: res.message });
      if (res.timeline) setTimeline(res.timeline);
    } catch {
      addAgentMessage({ role: "assistant", content: "Error processing request." });
    } finally {
      setAiLoading(false);
    }
  }, [aiInput, aiLoading, id]);

  const selectedSeg = timeline?.segments?.find((s: any) => s.id === selectedSegmentId);
  const audioDuration = timeline?.audio?.duration_sec || 60;
  const audioUrl = timeline?.audio?.url ? getMediaUrl(timeline.audio.url) : "";

  // Open properties when segment selected
  useEffect(() => {
    if (selectedSeg && rightPanel !== "ai") setRightPanel("properties");
  }, [selectedSegmentId]);

  if (loading)
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  if (!timeline)
    return (
      <div className="flex h-screen items-center justify-center flex-col gap-4">
        <p className="text-muted-foreground">No timeline found</p>
        <Button asChild>
          <Link href="/projects">Back</Link>
        </Button>
      </div>
    );

  return (
    <div className="flex h-screen flex-col bg-background">
      <audio
        ref={audioRef}
        src={audioUrl}
        muted={muted}
        preload="auto"
        onEnded={() => { setIsPlaying(false); seekTo(0); }}
      />

      {/* Top Bar */}
      <header className="flex h-11 items-center justify-between border-b border-border px-3 flex-shrink-0 bg-[#0d0d14]">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0" asChild>
            <Link href="/projects"><ArrowLeft className="h-3.5 w-3.5" /></Link>
          </Button>
          <Film className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-medium truncate max-w-[100px]">{timeline.project_id?.slice(0, 8)}</span>
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">v{timeline.version}</Badge>
        </div>

        {/* Center toolbar */}
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={undo} title="Undo (Cmd+Z)">
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={redo} title="Redo (Cmd+Shift+Z)">
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <div className="w-px h-5 bg-border mx-1" />
          <Button variant={snapToGrid ? "secondary" : "ghost"} size="sm" className="h-7 px-2 text-xs" onClick={toggleSnapToGrid} title="Snap to Grid">
            <Magnet className="h-3.5 w-3.5" />
          </Button>
          {selectedSegmentId && (
            <>
              <div className="w-px h-5 bg-border mx-1" />
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { splitSegment(selectedSegmentId, currentTime); toast.success("Split"); }} title="Split (S)">
                <Scissors className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { copySegment(selectedSeg); toast.success("Copied"); }} title="Copy (Cmd+C)">
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { duplicateSegment(selectedSegmentId); toast.success("Duplicated"); }} title="Duplicate (Cmd+D)">
                <CopyPlus className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant={rightPanel === "ai" ? "secondary" : "ghost"} size="sm" className="h-7 px-2 text-xs" onClick={() => setRightPanel(rightPanel === "ai" ? null : "ai")}>
            <Sparkles className="h-3.5 w-3.5 mr-1" />AI
          </Button>
          <Button variant={rightPanel === "style" ? "secondary" : "ghost"} size="sm" className="h-7 px-2 text-xs" onClick={() => setRightPanel(rightPanel === "style" ? null : "style")}>
            <Palette className="h-3.5 w-3.5 mr-1" />Style
          </Button>
          <div className="w-px h-5 bg-border" />
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={handleSave} disabled={saving}>
            <Save className="h-3.5 w-3.5 mr-1" />{saving ? "..." : "Save"}
          </Button>
          {downloadReady ? (
            <Button size="sm" className="h-7 px-2 text-xs bg-green-600 hover:bg-green-700" onClick={handleDownload}>
              <CheckCircle className="h-3.5 w-3.5 mr-1" />Download
            </Button>
          ) : (
            <Button size="sm" className="h-7 px-2 text-xs" onClick={handleRender} disabled={renderProgress !== null}>
              <Download className="h-3.5 w-3.5 mr-1" />{renderProgress !== null ? `${renderProgress}%` : "Export"}
            </Button>
          )}
        </div>
      </header>

      {renderProgress !== null && (
        <div className="h-1 bg-secondary flex-shrink-0">
          <div className="h-full bg-primary transition-all duration-300" style={{ width: `${renderProgress}%` }} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-1 flex-col min-w-0">
          {/* Preview */}
          <div className="flex-1 flex items-center justify-center bg-black/50 p-3 min-h-0">
            <div className="relative bg-black rounded-lg overflow-hidden shadow-2xl w-full" style={{ aspectRatio: "16/9", maxHeight: "55vh" }}>
              <PreviewPlayer timeline={timeline} currentTime={currentTime} isPlaying={isPlaying} />
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-between border-t border-border py-1.5 px-4 flex-shrink-0 bg-[#0d0d14]">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => seekTo(0)}>
                <SkipBack className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-9 w-9" onClick={togglePlayback}>
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => seekTo(currentTime + 5)}>
                <SkipForward className="h-3.5 w-3.5" />
              </Button>
              <span className="text-xs font-mono text-muted-foreground ml-2 w-24">
                {fmt(currentTime)} / {fmtShort(audioDuration)}
              </span>
            </div>

            <div className="flex-1 mx-4 max-w-2xl">
              <input
                type="range" min={0} max={audioDuration} value={currentTime} step={0.05}
                onChange={(e) => seekTo(parseFloat(e.target.value))}
                className="w-full h-1.5 accent-primary cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={playbackRate}
                onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
                className="h-7 rounded border border-border bg-background px-1.5 text-[10px] text-muted-foreground"
              >
                <option value={0.25}>0.25x</option>
                <option value={0.5}>0.5x</option>
                <option value={0.75}>0.75x</option>
                <option value={1}>1x</option>
                <option value={1.25}>1.25x</option>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
                <option value={4}>4x</option>
              </select>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setMuted(!muted)}>
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </Button>
              <input
                type="range" min={0} max={1} step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => { setVolume(parseFloat(e.target.value)); if (muted) setMuted(false); }}
                className="w-16 h-1 accent-primary cursor-pointer"
              />
            </div>
          </div>

          {/* Timeline */}
          <TimelinePanel
            timeline={timeline} currentTime={currentTime} audioDuration={audioDuration}
            selectedSegmentId={selectedSegmentId} zoom={zoom} setZoom={setZoom}
            onSeek={seekTo} onSelectSegment={selectSegment} updateTimeline={updateTimeline} snapToGrid={snapToGrid}
          />
        </div>

        {/* Right Panel */}
        {rightPanel && (
          <div className="w-80 border-l border-border overflow-y-auto flex-shrink-0 bg-[#0d0d14]">
            {rightPanel === "ai" ? (
              <AIPanel messages={agentMessages} input={aiInput} setInput={setAiInput} loading={aiLoading}
                onSend={handleAIChat} chatRef={chatRef} onClose={() => setRightPanel(null)} />
            ) : rightPanel === "style" ? (
              <GlobalStylePanel
                timeline={timeline}
                onUpdate={(updates: any) => updateTimeline((t: any) => ({ ...t, version: t.version + 1, global_style: { ...t.global_style, ...updates } }))}
                onOutputUpdate={(updates: any) => updateTimeline((t: any) => ({ ...t, version: t.version + 1, output: { ...t.output, ...updates } }))}
                onClose={() => setRightPanel(null)}
              />
            ) : selectedSeg ? (
              <PropertiesPanel
                seg={selectedSeg} timeline={timeline} currentTime={currentTime}
                onUpdate={(updates: any) => {
                  updateTimeline((t: any) => ({
                    ...t, version: t.version + 1,
                    segments: t.segments.map((s: any) => s.id === selectedSeg.id
                      ? { ...s, ...updates, edit_history: [...(s.edit_history || []), { version: t.version + 1, tool: "manual", prompt: "manual edit", timestamp: new Date().toISOString() }] }
                      : s),
                  }));
                }}
                onSplit={() => { splitSegment(selectedSeg.id, currentTime); toast.success("Split at playhead"); }}
                onDuplicate={() => { duplicateSegment(selectedSeg.id); toast.success("Duplicated"); }}
                onDelete={() => {
                  updateTimeline((t: any) => ({ ...t, version: t.version + 1, segments: t.segments.filter((s: any) => s.id !== selectedSeg.id) }));
                  selectSegment(null); setRightPanel(null);
                }}
                onClose={() => { selectSegment(null); setRightPanel(null); }}
              />
            ) : (
              <div className="flex items-center justify-center h-full text-sm text-muted-foreground">Select a segment to edit</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Preview Player ──────────────────────────────────────

function PreviewPlayer({ timeline, currentTime, isPlaying }: { timeline: any; currentTime: number; isPlaying: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [activeSegId, setActiveSegId] = useState("");
  const [videoError, setVideoError] = useState(false);
  const lastSyncRef = useRef(0);

  const seg = useMemo(() => {
    return timeline.segments?.find((s: any) => currentTime >= s.start_sec && currentTime < s.end_sec) || null;
  }, [timeline.segments, currentTime]);

  // Load new clip when segment changes
  useEffect(() => {
    if (!seg) return;
    if (seg.id !== activeSegId) {
      setActiveSegId(seg.id);
      setVideoError(false);
      if (seg.clip?.type === "video" && videoRef.current) {
        const url = getMediaUrl(seg.clip.local_path);
        if (url) {
          videoRef.current.src = url;
          const clipOffset = currentTime - seg.start_sec + (seg.clip.trim_start_sec || 0);
          videoRef.current.currentTime = clipOffset;
          videoRef.current.load();
          if (isPlaying) videoRef.current.play().catch(() => {});
        }
      }
    }
  }, [seg?.id]);

  // Keep video in sync with audio
  useEffect(() => {
    if (!videoRef.current || !seg || seg.clip?.type !== "video" || videoError) return;

    const syncVideo = () => {
      if (!videoRef.current || !seg) return;
      const expectedTime = currentTime - seg.start_sec + (seg.clip.trim_start_sec || 0);
      const drift = Math.abs(expectedTime - videoRef.current.currentTime);
      if (drift > 0.3 && Date.now() - lastSyncRef.current > 500) {
        videoRef.current.currentTime = expectedTime;
        lastSyncRef.current = Date.now();
      }
    };

    if (isPlaying) {
      const interval = setInterval(syncVideo, 250);
      return () => clearInterval(interval);
    } else {
      const expectedTime = currentTime - seg.start_sec + (seg.clip.trim_start_sec || 0);
      videoRef.current.currentTime = expectedTime;
    }
  }, [currentTime, isPlaying, seg?.id, videoError]);

  // Sync play/pause
  useEffect(() => {
    if (!videoRef.current || !seg || seg.clip?.type !== "video" || videoError) return;
    if (isPlaying) videoRef.current.play().catch(() => {});
    else videoRef.current.pause();
  }, [isPlaying, seg?.clip?.type, videoError]);

  if (!seg) {
    return (
      <div className="flex items-center justify-center w-full h-full bg-black">
        <div className="text-center text-muted-foreground">
          <Film className="h-10 w-10 mx-auto mb-2 opacity-30" />
          <p className="text-sm opacity-50">Preview</p>
        </div>
      </div>
    );
  }

  const clipUrl = getMediaUrl(seg.clip?.local_path);
  const thumbnailUrl = seg.clip?.thumbnail_url;
  const isVideo = seg.clip?.type === "video";
  const kenBurns = seg.ken_burns?.enabled;
  const segProgress = (currentTime - seg.start_sec) / seg.duration_sec;
  const effects = seg.effects || {};

  const kenBurnsStyle = kenBurns ? {
    transform: `scale(${1 + (((seg.ken_burns?.zoom_to || 1.08) - 1) * segProgress)})`,
    transformOrigin: seg.ken_burns?.direction?.replace("-", " ") || "center",
    transition: "transform 0.1s linear",
  } : undefined;

  const effectsFilter = [
    effects.brightness != null && effects.brightness !== 100 ? `brightness(${effects.brightness / 100})` : "",
    effects.contrast != null && effects.contrast !== 100 ? `contrast(${effects.contrast / 100})` : "",
    effects.saturation != null && effects.saturation !== 100 ? `saturate(${effects.saturation / 100})` : "",
    effects.blur ? `blur(${effects.blur}px)` : "",
  ].filter(Boolean).join(" ") || undefined;

  const effectsOpacity = effects.opacity != null ? effects.opacity / 100 : 1;
  const fitMode = effects.fit === "cover" ? "object-cover" : effects.fit === "fill" ? "object-fill" : "object-contain";

  return (
    <div className="relative w-full h-full bg-black overflow-hidden" key={seg.id}>
      <div
        className="absolute inset-0 w-full h-full"
        style={{
          animation: seg.transition_in?.type === "fade" ? `segFadeIn ${(seg.transition_in?.duration_ms || 300) / 1000}s ease`
            : seg.transition_in?.type === "slide-left" ? `slideFromRight ${(seg.transition_in?.duration_ms || 300) / 1000}s ease`
            : seg.transition_in?.type === "slide-right" ? `slideFromLeft ${(seg.transition_in?.duration_ms || 300) / 1000}s ease`
            : seg.transition_in?.type === "zoom" ? `zoomIn ${(seg.transition_in?.duration_ms || 300) / 1000}s ease`
            : undefined,
        }}
      >
        {isVideo && clipUrl && !videoError ? (
          <video ref={videoRef} muted playsInline className={`absolute inset-0 w-full h-full ${fitMode}`}
            style={{ filter: effectsFilter, opacity: effectsOpacity }} onError={() => setVideoError(true)} />
        ) : thumbnailUrl || clipUrl ? (
          <img src={thumbnailUrl || clipUrl || ""} alt="" className={`absolute inset-0 w-full h-full ${fitMode}`}
            style={{ ...kenBurnsStyle, filter: effectsFilter, opacity: effectsOpacity }}
            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
        ) : (
          <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-900 to-gray-800">
            <div className="text-center">
              <Film className="h-12 w-12 mx-auto mb-2 text-gray-600" />
              <p className="text-xs text-gray-500">No clip — {seg.clip?.search_query || "searching..."}</p>
            </div>
          </div>
        )}
      </div>

      <TextOverlayDisplay overlays={seg.overlays} currentTime={currentTime} segStart={seg.start_sec} />
      <CaptionOverlay seg={seg} currentTime={currentTime} globalStyle={timeline.global_style} />

      <div className="absolute top-2 left-2 bg-black/50 rounded px-1.5 py-0.5 text-[9px] text-white/60 pointer-events-none">
        Seg {(seg.index ?? 0) + 1} &middot; {seg.clip?.type === "video" ? "VID" : "IMG"}
      </div>
    </div>
  );
}

// ─── Text Overlay Display ────────────────────────────────

function TextOverlayDisplay({ overlays, currentTime, segStart }: { overlays: any[]; currentTime: number; segStart: number }) {
  if (!overlays?.length) return null;

  const active = overlays.filter((o: any) => {
    const oStart = o.start_sec != null ? o.start_sec : (segStart + (o.appear_at_sec || 0));
    const oEnd = o.end_sec != null ? o.end_sec : (segStart + (o.disappear_at_sec || 999));
    return currentTime >= oStart && currentTime < oEnd;
  });
  if (active.length === 0) return null;

  return (
    <>
      {active.map((o: any, i: number) => {
        const posMap: Record<string, string> = {
          "center": "top-[40%] left-1/2 -translate-x-1/2 -translate-y-1/2",
          "top-center": "top-[15%] left-1/2 -translate-x-1/2",
          "bottom-center": "bottom-[15%] left-1/2 -translate-x-1/2",
        };
        const pos = posMap[o.position || "center"] || posMap["center"];
        return (
          <div key={o.id || i} className={`absolute ${pos} text-center z-10`}
            style={{
              color: o.style?.color || o.color || "#FFFFFF",
              fontSize: `${((o.style?.fontSize || o.font_size || 64) / 2.5)}px`,
              fontWeight: o.style?.fontWeight || "bold",
              backgroundColor: o.style?.background || "rgba(0,0,0,0.7)",
              padding: o.style?.padding || "8px 20px",
              borderRadius: o.style?.borderRadius || "8px",
              animation: o.style?.animation === "slide-up" ? "slideUp 0.3s ease-out"
                : o.style?.animation === "typewriter" ? "fadeIn 0.1s ease-out"
                : "scaleIn 0.25s ease-out",
              letterSpacing: "1.5px",
              textShadow: "0 2px 8px rgba(0,0,0,0.5)",
            }}>
            {o.text || o.content}
          </div>
        );
      })}
    </>
  );
}

// ─── Caption Overlay ─────────────────────────────────────

function CaptionOverlay({ seg, currentTime, globalStyle }: { seg: any; currentTime: number; globalStyle: any }) {
  if (!seg?.caption?.enabled || seg.caption.mode === "none") return null;

  const captionColor = seg.caption?.style_override?.caption_color || globalStyle?.caption_color || "#FFFFFF";
  const captionSize = seg.caption?.style_override?.caption_size || globalStyle?.caption_size || 48;
  const captionBg = seg.caption?.style_override?.caption_bg || globalStyle?.caption_bg || "rgba(0,0,0,0.55)";
  const captionFont = seg.caption?.style_override?.caption_font || globalStyle?.caption_font || "Inter";
  const captionPosition = seg.caption?.style_override?.caption_position || globalStyle?.caption_position || "bottom-center";

  const posClass = captionPosition === "top-center" ? "top-[10%]" : captionPosition === "center" ? "top-[45%] -translate-y-1/2" : "bottom-[10%]";

  if (seg.caption.mode === "word-by-word" && seg.transcript?.words?.length) {
    const words = seg.transcript.words;
    const currentWordIdx = words.findIndex((w: any) => currentTime >= w.t && currentTime < w.end);
    if (currentWordIdx === -1) return null;

    // Show a window of words around the current word for context
    const windowSize = 3;
    const startIdx = Math.max(0, currentWordIdx - windowSize);
    const endIdx = Math.min(words.length - 1, currentWordIdx + windowSize);
    const visibleWords = words.slice(startIdx, endIdx + 1);

    return (
      <div className={`absolute ${posClass} left-1/2 -translate-x-1/2 text-center pointer-events-none`}
        style={{ fontFamily: captionFont, maxWidth: "85%" }}>
        <div style={{ backgroundColor: captionBg, padding: "8px 20px", borderRadius: "10px", backdropFilter: "blur(8px)" }}>
          <span className="inline">
            {visibleWords.map((w: any, i: number) => {
              const globalIdx = startIdx + i;
              const isActive = globalIdx === currentWordIdx;
              return (
                <span key={`${w.word}-${w.t}-${i}`} style={{
                  color: isActive ? captionColor : `${captionColor}88`,
                  fontSize: `${(isActive ? captionSize * 1.1 : captionSize) / 2.5}px`,
                  fontWeight: isActive ? "800" : "600",
                  transition: "all 0.12s ease-out",
                  textShadow: isActive ? "0 2px 12px rgba(0,0,0,0.6)" : "none",
                  display: "inline",
                }}>
                  {w.word}{" "}
                </span>
              );
            })}
          </span>
        </div>
      </div>
    );
  }

  if (seg.caption.mode === "full-line") {
    return (
      <div className={`absolute ${posClass} left-1/2 -translate-x-1/2 text-center pointer-events-none`}
        style={{ fontFamily: captionFont, maxWidth: "80%" }}>
        <div style={{
          color: captionColor, fontSize: `${captionSize / 3}px`, fontWeight: "700",
          backgroundColor: captionBg, padding: "6px 16px", borderRadius: "8px",
          backdropFilter: "blur(8px)", textShadow: "0 2px 8px rgba(0,0,0,0.4)",
        }}>
          {seg.transcript?.text || ""}
        </div>
      </div>
    );
  }

  return null;
}

// ─── Timing Editor ───────────────────────────────────────

function TimingEditor({ seg, onUpdate }: { seg: any; onUpdate: (u: any) => void }) {
  const [startVal, setStartVal] = useState(String(seg.start_sec ?? 0));
  const [endVal, setEndVal] = useState(String(seg.end_sec ?? 0));
  const [durVal, setDurVal] = useState(String(seg.duration_sec ?? 0));

  useEffect(() => {
    setStartVal(String(seg.start_sec ?? 0));
    setEndVal(String(seg.end_sec ?? 0));
    setDurVal(String(seg.duration_sec ?? 0));
  }, [seg.id, seg.start_sec, seg.end_sec, seg.duration_sec]);

  const commitStart = () => {
    const v = parseFloat(startVal);
    if (!isNaN(v) && v >= 0 && v < (parseFloat(endVal) || seg.end_sec)) onUpdate({ start_sec: v, duration_sec: (parseFloat(endVal) || seg.end_sec) - v });
    else setStartVal(String(seg.start_sec ?? 0));
  };
  const commitEnd = () => {
    const v = parseFloat(endVal);
    if (!isNaN(v) && v > (parseFloat(startVal) || seg.start_sec)) onUpdate({ end_sec: v, duration_sec: v - (parseFloat(startVal) || seg.start_sec) });
    else setEndVal(String(seg.end_sec ?? 0));
  };
  const commitDur = () => {
    const v = parseFloat(durVal);
    if (!isNaN(v) && v > 0) { const s = parseFloat(startVal) || seg.start_sec; onUpdate({ end_sec: s + v, duration_sec: v }); }
    else setDurVal(String(seg.duration_sec ?? 0));
  };

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium flex items-center gap-1.5">
        <Clock className="h-3 w-3 text-muted-foreground" /> Timing
      </label>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] text-muted-foreground">Start (s)</label>
          <Input type="text" inputMode="decimal" value={startVal} onChange={(e) => setStartVal(e.target.value)}
            onBlur={commitStart} onKeyDown={(e) => e.key === "Enter" && commitStart()} className="text-xs h-7" />
        </div>
        <div>
          <label className="text-[10px] text-muted-foreground">End (s)</label>
          <Input type="text" inputMode="decimal" value={endVal} onChange={(e) => setEndVal(e.target.value)}
            onBlur={commitEnd} onKeyDown={(e) => e.key === "Enter" && commitEnd()} className="text-xs h-7" />
        </div>
        <div>
          <label className="text-[10px] text-muted-foreground">Duration</label>
          <Input type="text" inputMode="decimal" value={durVal} onChange={(e) => setDurVal(e.target.value)}
            onBlur={commitDur} onKeyDown={(e) => e.key === "Enter" && commitDur()} className="text-xs h-7" />
        </div>
      </div>
    </div>
  );
}

// ─── Timeline Panel ──────────────────────────────────────

function TimelinePanel({
  timeline, currentTime, audioDuration, selectedSegmentId, zoom, setZoom, onSeek, onSelectSegment, updateTimeline, snapToGrid,
}: {
  timeline: any; currentTime: number; audioDuration: number; selectedSegmentId: string | null;
  zoom: number; setZoom: (z: number) => void; onSeek: (time: number) => void; onSelectSegment: (id: string | null) => void;
  updateTimeline: (fn: (t: any) => any) => void; snapToGrid: boolean;
}) {
  const timelineRef = useRef<HTMLDivElement>(null);
  const [resizing, setResizing] = useState<{ segId: string; edge: "start" | "end"; startX: number; origVal: number } | null>(null);

  const pxPerSec = zoom / 10;
  const totalWidth = Math.max(600, audioDuration * pxPerSec);

  const handleTrackClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const time = (x / totalWidth) * audioDuration;
    onSeek(time);
  }, [audioDuration, onSeek, totalWidth]);

  // Handle segment resize via drag
  useEffect(() => {
    if (!resizing) return;
    const handleMouseMove = (e: MouseEvent) => {
      const dx = e.clientX - resizing.startX;
      const dt = (dx / totalWidth) * audioDuration;
      let newVal = resizing.origVal + dt;
      if (snapToGrid) newVal = Math.round(newVal * 4) / 4;

      updateTimeline((t: any) => ({
        ...t,
        segments: t.segments.map((s: any) => {
          if (s.id !== resizing.segId) return s;
          if (resizing.edge === "start") {
            const v = Math.max(0, Math.min(newVal, s.end_sec - 0.1));
            return { ...s, start_sec: v, duration_sec: s.end_sec - v };
          } else {
            const v = Math.max(s.start_sec + 0.1, newVal);
            return { ...s, end_sec: v, duration_sec: v - s.start_sec };
          }
        }),
      }));
    };
    const handleMouseUp = () => setResizing(null);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => { window.removeEventListener("mousemove", handleMouseMove); window.removeEventListener("mouseup", handleMouseUp); };
  }, [resizing, totalWidth, audioDuration, snapToGrid]);

  // Auto-scroll to keep playhead visible
  useEffect(() => {
    if (!timelineRef.current) return;
    const container = timelineRef.current;
    const playheadX = (currentTime / audioDuration) * totalWidth;
    const clientWidth = container.clientWidth - 80;
    if (playheadX < container.scrollLeft || playheadX > container.scrollLeft + clientWidth) {
      container.scrollLeft = playheadX - clientWidth / 2;
    }
  }, [currentTime, audioDuration, totalWidth]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom + (e.deltaY > 0 ? -10 : 10)); }
  }, [zoom, setZoom]);

  const renderSegment = (seg: any, trackType: "clips" | "text") => {
    const left = (seg.start_sec / audioDuration) * totalWidth;
    const width = (seg.duration_sec / audioDuration) * totalWidth;
    const isSelected = seg.id === selectedSegmentId;

    return (
      <div key={`${seg.id}-${trackType}`}
        className={`absolute top-1 bottom-1 rounded group cursor-pointer overflow-hidden transition-all
          ${isSelected ? "ring-2 ring-white/40 z-10 brightness-125" : "hover:brightness-110"}`}
        style={{
          left: `${left}px`, width: `${Math.max(width, 4)}px`,
          backgroundColor: trackType === "clips" ? (isSelected ? "rgba(59,130,246,0.8)" : "rgba(59,130,246,0.5)")
            : (isSelected ? "rgba(245,158,11,0.8)" : "rgba(245,158,11,0.5)"),
          borderWidth: 1,
          borderColor: trackType === "clips" ? (isSelected ? "rgba(96,165,250,0.6)" : "rgba(96,165,250,0.3)")
            : (isSelected ? "rgba(251,191,36,0.6)" : "rgba(251,191,36,0.3)"),
        }}
        onClick={(e) => { e.stopPropagation(); onSelectSegment(seg.id); }}>
        {/* Resize handles */}
        <div className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize opacity-0 group-hover:opacity-100 bg-white/30 rounded-l z-20"
          onMouseDown={(e) => { e.stopPropagation(); setResizing({ segId: seg.id, edge: "start", startX: e.clientX, origVal: seg.start_sec }); }} />
        <div className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize opacity-0 group-hover:opacity-100 bg-white/30 rounded-r z-20"
          onMouseDown={(e) => { e.stopPropagation(); setResizing({ segId: seg.id, edge: "end", startX: e.clientX, origVal: seg.end_sec }); }} />

        {trackType === "clips" && seg.clip?.thumbnail_url && width > 30 && (
          <img src={seg.clip.thumbnail_url} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25" />
        )}
        <div className="relative z-10 flex items-center h-full px-1.5">
          <span className="text-[9px] text-white/90 truncate font-medium">
            {trackType === "clips" ? `${seg.clip?.type === "video" ? "🎬" : "🖼️"} ${seg.transcript?.text?.slice(0, Math.max(3, Math.floor(width / 6)))}` : seg.transcript?.text?.slice(0, Math.max(3, Math.floor(width / 5)))}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="border-t border-border bg-[#0a0a14] flex-shrink-0" onWheel={handleWheel}>
      <div className="flex items-center justify-between px-3 py-1 border-b border-border/30">
        <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Timeline</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setZoom(zoom - 15)}><ZoomOut className="h-2.5 w-2.5" /></Button>
          <span className="text-[10px] text-muted-foreground w-8 text-center">{zoom}%</span>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setZoom(zoom + 15)}><ZoomIn className="h-2.5 w-2.5" /></Button>
          <span className="text-[10px] text-muted-foreground ml-2">{timeline.segments?.length || 0} segments</span>
        </div>
      </div>

      <div ref={timelineRef} className="overflow-x-auto overflow-y-hidden" style={{ maxHeight: "200px" }}>
        <div style={{ width: `${totalWidth + 80}px` }}>
          {/* Ruler */}
          <div className="flex h-5 border-b border-border/20">
            <div className="flex-shrink-0 w-20 border-r border-border/30" />
            <div className="relative flex-1 cursor-pointer" style={{ width: `${totalWidth}px` }} onClick={handleTrackClick}>
              {Array.from({ length: Math.ceil(audioDuration) + 1 }).map((_, i) => (
                <div key={i} className="absolute top-0 bottom-0 border-l border-border/15 text-[9px] text-muted-foreground/60 pl-0.5"
                  style={{ left: `${(i / audioDuration) * totalWidth}px` }}>
                  {i % Math.max(1, Math.round(10 / pxPerSec)) === 0 ? fmtShort(i) : ""}
                </div>
              ))}
              <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-30 pointer-events-none" style={{ left: `${(currentTime / audioDuration) * totalWidth}px` }}>
                <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-2 h-2 bg-red-500 rotate-45 rounded-[1px]" />
              </div>
            </div>
          </div>

          {/* Audio track */}
          <div className="flex h-10 border-b border-border/20">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[9px] text-muted-foreground gap-1">
              <Volume2 className="h-2.5 w-2.5" /> Audio
            </div>
            <div className="relative flex-1 cursor-pointer" style={{ width: `${totalWidth}px` }} onClick={handleTrackClick}>
              <div className="absolute top-1 bottom-1 left-0 right-0 rounded bg-emerald-500/40 border border-emerald-400/20">
                <div className="flex items-center h-full px-0.5 gap-[1px] overflow-hidden">
                  {Array.from({ length: Math.min(200, Math.floor(totalWidth / 3)) }).map((_, i) => (
                    <div key={i} className="flex-1 bg-emerald-300/50 rounded-[1px] min-w-[1px]"
                      style={{ height: `${20 + Math.sin(i * 0.5) * 30 + Math.cos(i * 1.1) * 20}%` }} />
                  ))}
                </div>
              </div>
              <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none" style={{ left: `${(currentTime / audioDuration) * totalWidth}px` }} />
            </div>
          </div>

          {/* Clips track */}
          <div className="flex h-12 border-b border-border/20">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[9px] text-muted-foreground gap-1">
              <Film className="h-2.5 w-2.5" /> Clips
            </div>
            <div className="relative flex-1 cursor-pointer" style={{ width: `${totalWidth}px` }} onClick={handleTrackClick}>
              {(timeline.segments || []).map((seg: any) => renderSegment(seg, "clips"))}
              <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none" style={{ left: `${(currentTime / audioDuration) * totalWidth}px` }} />
            </div>
          </div>

          {/* Text track */}
          <div className="flex h-12 border-b border-border/20">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[9px] text-muted-foreground gap-1">
              <Type className="h-2.5 w-2.5" /> Captions
            </div>
            <div className="relative flex-1 cursor-pointer" style={{ width: `${totalWidth}px` }} onClick={handleTrackClick}>
              {(timeline.segments || []).map((seg: any) => renderSegment(seg, "text"))}
              <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none" style={{ left: `${(currentTime / audioDuration) * totalWidth}px` }} />
            </div>
          </div>

          {/* Overlays track */}
          <div className="flex h-10">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[9px] text-muted-foreground gap-1">
              <Layers className="h-2.5 w-2.5" /> Overlays
            </div>
            <div className="relative flex-1 cursor-pointer" style={{ width: `${totalWidth}px` }} onClick={handleTrackClick}>
              {(timeline.segments || []).flatMap((seg: any) =>
                (seg.overlays || []).map((ov: any, oi: number) => {
                  const ovStart = ov.start_sec ?? (seg.start_sec + (ov.appear_at_sec || 0));
                  const ovEnd = ov.end_sec ?? (seg.start_sec + (ov.disappear_at_sec || seg.duration_sec));
                  const left = (ovStart / audioDuration) * totalWidth;
                  const width = ((ovEnd - ovStart) / audioDuration) * totalWidth;
                  return (
                    <div key={`${seg.id}-ov-${oi}`}
                      className="absolute top-1 bottom-1 rounded bg-purple-500/50 border border-purple-400/30 overflow-hidden"
                      style={{ left: `${left}px`, width: `${Math.max(width, 4)}px` }}
                      onClick={(e) => { e.stopPropagation(); onSelectSegment(seg.id); }}>
                      <div className="flex items-center h-full px-1">
                        <span className="text-[8px] text-white/80 truncate">{ov.text || ov.content}</span>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none" style={{ left: `${(currentTime / audioDuration) * totalWidth}px` }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Properties Panel ────────────────────────────────────

function PropertiesPanel({
  seg, timeline, currentTime, onUpdate, onSplit, onDuplicate, onDelete, onClose,
}: {
  seg: any; timeline: any; currentTime: number;
  onUpdate: (u: any) => void; onSplit: () => void; onDuplicate: () => void; onDelete: () => void; onClose: () => void;
}) {
  const clipUrl = getMediaUrl(seg.clip?.local_path);
  const thumbnailUrl = seg.clip?.thumbnail_url;
  const [activeTab, setActiveTab] = useState<"clip" | "caption" | "overlay" | "effects">("clip");
  const [newOverlayText, setNewOverlayText] = useState("");

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Settings className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-semibold">Segment {(seg.index ?? 0) + 1}</span>
          <Badge variant="secondary" className="text-[9px] px-1 py-0">{fmtShort(seg.start_sec)} — {fmtShort(seg.end_sec)}</Badge>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-accent text-muted-foreground text-xs">×</button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        {(["clip", "caption", "overlay", "effects"] as const).map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`flex-1 py-1.5 text-[10px] font-medium capitalize transition-colors
              ${activeTab === tab ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"}`}>
            {tab}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {activeTab === "clip" && (
          <>
            {(thumbnailUrl || clipUrl) && (
              <div className="rounded-lg overflow-hidden border border-border">
                {seg.clip?.type === "video" && clipUrl ? (
                  <video src={clipUrl} muted playsInline className="w-full h-28 object-cover"
                    onMouseEnter={(e) => (e.target as HTMLVideoElement).play()}
                    onMouseLeave={(e) => { const v = e.target as HTMLVideoElement; v.pause(); v.currentTime = 0; }} />
                ) : (
                  <img src={thumbnailUrl || clipUrl || ""} alt="" className="w-full h-28 object-cover" />
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <Badge variant="secondary" className="text-[9px]">{seg.clip?.type === "video" ? "Video" : "Image"}</Badge>
              {seg.clip?.search_query && <span className="text-[9px] text-muted-foreground truncate">&quot;{seg.clip.search_query}&quot;</span>}
            </div>

            <TimingEditor seg={seg} onUpdate={onUpdate} />

            {seg.clip?.type === "video" && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Clip Trim</label>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-muted-foreground">Trim Start</label>
                      <Input type="number" step={0.1} min={0} value={seg.clip?.trim_start_sec || 0}
                        onChange={(e) => onUpdate({ clip: { ...seg.clip, trim_start_sec: parseFloat(e.target.value) || 0 } })} className="text-xs h-7" />
                    </div>
                    <div>
                      <label className="text-[10px] text-muted-foreground">Trim End</label>
                      <Input type="number" step={0.1} min={0} value={seg.clip?.trim_end_sec || seg.duration_sec}
                        onChange={(e) => onUpdate({ clip: { ...seg.clip, trim_end_sec: parseFloat(e.target.value) || seg.duration_sec } })} className="text-xs h-7" />
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Clip Speed</label>
                  <select value={seg.clip?.speed || 1} onChange={(e) => onUpdate({ clip: { ...seg.clip, speed: parseFloat(e.target.value) } })}
                    className="w-full h-7 rounded border border-input bg-background px-2 text-xs">
                    <option value={0.25}>0.25x (Slow Motion)</option>
                    <option value={0.5}>0.5x</option>
                    <option value={0.75}>0.75x</option>
                    <option value={1}>1x (Normal)</option>
                    <option value={1.5}>1.5x</option>
                    <option value={2}>2x (Fast)</option>
                    <option value={4}>4x</option>
                  </select>
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium">Transition In</label>
              <div className="grid grid-cols-2 gap-2">
                <select value={seg.transition_in?.type || "fade"}
                  onChange={(e) => onUpdate({ transition_in: { type: e.target.value, duration_ms: seg.transition_in?.duration_ms || 300 } })}
                  className="h-7 rounded border border-input bg-background px-2 text-xs">
                  <option value="none">None</option>
                  <option value="fade">Fade</option>
                  <option value="slide-left">Slide Left</option>
                  <option value="slide-right">Slide Right</option>
                  <option value="zoom">Zoom</option>
                  <option value="wipe-left">Wipe Left</option>
                  <option value="wipe-right">Wipe Right</option>
                  <option value="dissolve">Dissolve</option>
                </select>
                <Input type="number" step={50} min={0} max={2000} value={seg.transition_in?.duration_ms || 300}
                  onChange={(e) => onUpdate({ transition_in: { ...seg.transition_in, duration_ms: parseInt(e.target.value) || 300 } })}
                  className="text-xs h-7" placeholder="ms" />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium">Ken Burns Effect</label>
              <div className="grid grid-cols-2 gap-2">
                <select value={seg.ken_burns?.enabled ? "on" : "off"}
                  onChange={(e) => onUpdate({ ken_burns: { ...(seg.ken_burns || {}), enabled: e.target.value === "on" } })}
                  className="h-7 rounded border border-input bg-background px-2 text-xs">
                  <option value="off">Disabled</option>
                  <option value="on">Enabled</option>
                </select>
                {seg.ken_burns?.enabled && (
                  <select value={seg.ken_burns?.direction || "center"}
                    onChange={(e) => onUpdate({ ken_burns: { ...seg.ken_burns, direction: e.target.value } })}
                    className="h-7 rounded border border-input bg-background px-2 text-xs">
                    <option value="center">Center</option>
                    <option value="top-left">Top Left</option>
                    <option value="top-right">Top Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="bottom-right">Bottom Right</option>
                  </select>
                )}
              </div>
              {seg.ken_burns?.enabled && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-muted-foreground">Zoom From</label>
                    <Input type="number" step={0.01} min={0.5} max={2} value={seg.ken_burns?.zoom_from || 1}
                      onChange={(e) => onUpdate({ ken_burns: { ...seg.ken_burns, zoom_from: parseFloat(e.target.value) || 1 } })} className="text-xs h-7" />
                  </div>
                  <div>
                    <label className="text-[10px] text-muted-foreground">Zoom To</label>
                    <Input type="number" step={0.01} min={0.5} max={2} value={seg.ken_burns?.zoom_to || 1.08}
                      onChange={(e) => onUpdate({ ken_burns: { ...seg.ken_burns, zoom_to: parseFloat(e.target.value) || 1.08 } })} className="text-xs h-7" />
                  </div>
                </div>
              )}
            </div>

            {seg.clip?.search_alternatives?.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Alternative Clips ({seg.clip.search_alternatives.length})</label>
                <div className="grid grid-cols-3 gap-1">
                  {seg.clip.search_alternatives.map((alt: any, i: number) => (
                    <button key={i} onClick={() => onUpdate({ clip: { ...seg.clip, asset_id: alt.asset_id, local_path: alt.local_path, thumbnail_url: alt.thumbnail_url, type: alt.type } })}
                      className="rounded overflow-hidden border border-border hover:border-primary transition-colors">
                      <img src={alt.thumbnail_url} alt="" className="w-full h-12 object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <Button variant="outline" size="sm" className="flex-1 text-[10px] h-7" onClick={onSplit}>
                <Scissors className="h-3 w-3 mr-1" /> Split
              </Button>
              <Button variant="outline" size="sm" className="flex-1 text-[10px] h-7" onClick={onDuplicate}>
                <CopyPlus className="h-3 w-3 mr-1" /> Duplicate
              </Button>
            </div>
            <Button variant="destructive" size="sm" className="w-full text-[10px] h-7" onClick={onDelete}>
              <Trash2 className="h-3 w-3 mr-1" /> Delete Segment
            </Button>
          </>
        )}

        {activeTab === "caption" && (
          <>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Caption Mode</label>
              <select value={seg.caption?.mode || "word-by-word"} onChange={(e) => onUpdate({ caption: { ...seg.caption, mode: e.target.value } })}
                className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
                <option value="word-by-word">Word by Word (Karaoke)</option>
                <option value="full-line">Full Line</option>
                <option value="none">Disabled</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Text</label>
              <Textarea value={seg.transcript?.text || ""} onChange={(e) => onUpdate({ transcript: { ...seg.transcript, text: e.target.value } })} rows={3} className="text-xs" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Font Size: {seg.caption?.style_override?.caption_size || timeline?.global_style?.caption_size || 48}px</label>
              <input type="range" min={16} max={120} value={seg.caption?.style_override?.caption_size || timeline?.global_style?.caption_size || 48}
                onChange={(e) => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption?.style_override, caption_size: parseInt(e.target.value) } } })}
                className="w-full h-1.5 accent-primary" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Color</label>
              <div className="flex gap-2">
                <input type="color" value={seg.caption?.style_override?.caption_color || "#FFFFFF"}
                  onChange={(e) => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption?.style_override, caption_color: e.target.value } } })}
                  className="h-8 w-10 rounded border border-border cursor-pointer" />
                <div className="flex gap-0.5">
                  {["#FFFFFF", "#FFD700", "#FF4444", "#00FF88", "#4488FF", "#FF44FF"].map((c) => (
                    <button key={c} className="w-6 h-8 rounded border border-border hover:border-primary transition" style={{ backgroundColor: c }}
                      onClick={() => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption?.style_override, caption_color: c } } })} />
                  ))}
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Background</label>
              <select value={seg.caption?.style_override?.caption_bg || timeline?.global_style?.caption_bg || "rgba(0,0,0,0.55)"}
                onChange={(e) => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption?.style_override, caption_bg: e.target.value } } })}
                className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
                <option value="rgba(0,0,0,0.7)">Dark (70%)</option>
                <option value="rgba(0,0,0,0.55)">Medium (55%)</option>
                <option value="rgba(0,0,0,0.35)">Light (35%)</option>
                <option value="rgba(0,0,0,0)">None</option>
                <option value="rgba(99,102,241,0.7)">Indigo</option>
                <option value="rgba(239,68,68,0.7)">Red</option>
                <option value="rgba(34,197,94,0.7)">Green</option>
                <option value="rgba(59,130,246,0.7)">Blue</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Position</label>
              <select value={seg.caption?.style_override?.caption_position || timeline?.global_style?.caption_position || "bottom-center"}
                onChange={(e) => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption?.style_override, caption_position: e.target.value } } })}
                className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
                <option value="bottom-center">Bottom Center</option>
                <option value="top-center">Top Center</option>
                <option value="center">Center</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Font</label>
              <select value={seg.caption?.style_override?.caption_font || timeline?.global_style?.caption_font || "Inter"}
                onChange={(e) => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption?.style_override, caption_font: e.target.value } } })}
                className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
                <option value="Inter">Inter</option>
                <option value="Arial">Arial</option>
                <option value="Georgia">Georgia</option>
                <option value="Courier New">Courier New</option>
                <option value="Impact">Impact</option>
                <option value="system-ui">System UI</option>
              </select>
            </div>
          </>
        )}

        {activeTab === "overlay" && (
          <>
            {(seg.overlays || []).map((ov: any, i: number) => (
              <div key={ov.id || i} className="p-2 rounded border border-border space-y-2 bg-secondary/30">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-medium text-muted-foreground">Overlay {i + 1}</span>
                  <Button variant="ghost" size="sm" className="h-5 w-5 p-0"
                    onClick={() => { const n = [...seg.overlays]; n.splice(i, 1); onUpdate({ overlays: n }); }}>
                    <Trash2 className="h-2.5 w-2.5" />
                  </Button>
                </div>
                <Input value={ov.text || ov.content || ""} onChange={(e) => { const n = [...seg.overlays]; n[i] = { ...ov, text: e.target.value, content: e.target.value }; onUpdate({ overlays: n }); }}
                  className="text-xs h-7" placeholder="Text content" />
                <div className="grid grid-cols-3 gap-1">
                  <div>
                    <label className="text-[9px] text-muted-foreground">Size</label>
                    <Input type="number" min={12} max={200} value={ov.style?.fontSize || ov.font_size || 64}
                      onChange={(e) => { const n = [...seg.overlays]; n[i] = { ...ov, font_size: parseInt(e.target.value), style: { ...(ov.style || {}), fontSize: parseInt(e.target.value) } }; onUpdate({ overlays: n }); }}
                      className="text-xs h-6" />
                  </div>
                  <div>
                    <label className="text-[9px] text-muted-foreground">Start</label>
                    <Input type="number" step={0.1} value={ov.start_sec ?? (ov.appear_at_sec || 0)}
                      onChange={(e) => { const n = [...seg.overlays]; const v = parseFloat(e.target.value) || 0; n[i] = { ...ov, start_sec: v, appear_at_sec: v - seg.start_sec }; onUpdate({ overlays: n }); }}
                      className="text-xs h-6" />
                  </div>
                  <div>
                    <label className="text-[9px] text-muted-foreground">End</label>
                    <Input type="number" step={0.1} value={ov.end_sec ?? (ov.disappear_at_sec || seg.duration_sec)}
                      onChange={(e) => { const n = [...seg.overlays]; const v = parseFloat(e.target.value) || seg.end_sec; n[i] = { ...ov, end_sec: v, disappear_at_sec: v - seg.start_sec }; onUpdate({ overlays: n }); }}
                      className="text-xs h-6" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <div>
                    <label className="text-[9px] text-muted-foreground">Color</label>
                    <input type="color" value={ov.style?.color || ov.color || "#FFFFFF"}
                      onChange={(e) => { const n = [...seg.overlays]; n[i] = { ...ov, color: e.target.value, style: { ...(ov.style || {}), color: e.target.value } }; onUpdate({ overlays: n }); }}
                      className="h-6 w-6 rounded border border-border cursor-pointer" />
                  </div>
                  <div>
                    <label className="text-[9px] text-muted-foreground">Animation</label>
                    <select value={ov.style?.animation || "scale-in"}
                      onChange={(e) => { const n = [...seg.overlays]; n[i] = { ...ov, style: { ...(ov.style || {}), animation: e.target.value } }; onUpdate({ overlays: n }); }}
                      className="w-full h-6 rounded border border-input bg-background px-1 text-[10px]">
                      <option value="scale-in">Scale In</option>
                      <option value="slide-up">Slide Up</option>
                      <option value="typewriter">Typewriter</option>
                      <option value="fade">Fade In</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[9px] text-muted-foreground">Position</label>
                  <select value={ov.position || "center"}
                    onChange={(e) => { const n = [...seg.overlays]; n[i] = { ...ov, position: e.target.value }; onUpdate({ overlays: n }); }}
                    className="w-full h-6 rounded border border-input bg-background px-1 text-[10px]">
                    <option value="center">Center</option>
                    <option value="top-center">Top Center</option>
                    <option value="bottom-center">Bottom Center</option>
                  </select>
                </div>
              </div>
            ))}
            <div className="space-y-1.5 pt-2 border-t border-border">
              <label className="text-xs font-medium">Add Text Overlay</label>
              <div className="flex gap-1.5">
                <Input value={newOverlayText} onChange={(e) => setNewOverlayText(e.target.value)} className="text-xs h-7" placeholder="Text to display..."
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newOverlayText.trim()) {
                      onUpdate({ overlays: [...(seg.overlays || []), { id: `ov_${Date.now()}`, type: "text", text: newOverlayText.trim(), content: newOverlayText.trim(),
                        start_sec: currentTime, end_sec: Math.min(currentTime + 2, seg.end_sec), appear_at_sec: currentTime - seg.start_sec, disappear_at_sec: Math.min(currentTime - seg.start_sec + 2, seg.duration_sec),
                        position: "center", style: { fontSize: 64, fontWeight: "bold", color: "#FFFFFF", background: "rgba(0,0,0,0.7)", padding: "12px 24px", borderRadius: "8px", animation: "scale-in" } }] });
                      setNewOverlayText("");
                    }
                  }} />
                <Button size="sm" className="h-7 px-2" disabled={!newOverlayText.trim()} onClick={() => {
                  if (!newOverlayText.trim()) return;
                  onUpdate({ overlays: [...(seg.overlays || []), { id: `ov_${Date.now()}`, type: "text", text: newOverlayText.trim(), content: newOverlayText.trim(),
                    start_sec: currentTime, end_sec: Math.min(currentTime + 2, seg.end_sec), appear_at_sec: currentTime - seg.start_sec, disappear_at_sec: Math.min(currentTime - seg.start_sec + 2, seg.duration_sec),
                    position: "center", style: { fontSize: 64, fontWeight: "bold", color: "#FFFFFF", background: "rgba(0,0,0,0.7)", padding: "12px 24px", borderRadius: "8px", animation: "scale-in" } }] });
                  setNewOverlayText("");
                }}>Add</Button>
              </div>
            </div>
          </>
        )}

        {activeTab === "effects" && (
          <>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Brightness: {seg.effects?.brightness ?? 100}%</label>
                <input type="range" min={0} max={200} step={5} value={seg.effects?.brightness ?? 100}
                  onChange={(e) => onUpdate({ effects: { ...(seg.effects || {}), brightness: parseInt(e.target.value) } })} className="w-full h-1.5 accent-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Contrast: {seg.effects?.contrast ?? 100}%</label>
                <input type="range" min={0} max={200} step={5} value={seg.effects?.contrast ?? 100}
                  onChange={(e) => onUpdate({ effects: { ...(seg.effects || {}), contrast: parseInt(e.target.value) } })} className="w-full h-1.5 accent-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Saturation: {seg.effects?.saturation ?? 100}%</label>
                <input type="range" min={0} max={200} step={5} value={seg.effects?.saturation ?? 100}
                  onChange={(e) => onUpdate({ effects: { ...(seg.effects || {}), saturation: parseInt(e.target.value) } })} className="w-full h-1.5 accent-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Blur: {seg.effects?.blur ?? 0}px</label>
                <input type="range" min={0} max={20} step={0.5} value={seg.effects?.blur ?? 0}
                  onChange={(e) => onUpdate({ effects: { ...(seg.effects || {}), blur: parseFloat(e.target.value) } })} className="w-full h-1.5 accent-primary" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Opacity: {seg.effects?.opacity ?? 100}%</label>
                <input type="range" min={0} max={100} step={5} value={seg.effects?.opacity ?? 100}
                  onChange={(e) => onUpdate({ effects: { ...(seg.effects || {}), opacity: parseInt(e.target.value) } })} className="w-full h-1.5 accent-primary" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Color Preset</label>
              <div className="grid grid-cols-3 gap-1">
                {[
                  { name: "Normal", b: 100, c: 100, s: 100 },
                  { name: "Warm", b: 105, c: 105, s: 120 },
                  { name: "Cool", b: 100, c: 110, s: 80 },
                  { name: "Vintage", b: 90, c: 120, s: 70 },
                  { name: "B&W", b: 100, c: 120, s: 0 },
                  { name: "Vivid", b: 105, c: 115, s: 140 },
                ].map((p) => (
                  <button key={p.name} onClick={() => onUpdate({ effects: { ...(seg.effects || {}), brightness: p.b, contrast: p.c, saturation: p.s } })}
                    className="px-2 py-1.5 text-[10px] rounded border border-border hover:border-primary transition bg-secondary/50">{p.name}</button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Fit Mode</label>
              <select value={seg.effects?.fit || "contain"} onChange={(e) => onUpdate({ effects: { ...(seg.effects || {}), fit: e.target.value } })}
                className="w-full h-7 rounded border border-input bg-background px-2 text-xs">
                <option value="contain">Contain (Letterbox)</option>
                <option value="cover">Cover (Crop)</option>
                <option value="fill">Fill (Stretch)</option>
              </select>
            </div>
          </>
        )}
      </div>

      {seg.edit_history?.length > 0 && (
        <div className="p-3 border-t border-border">
          <label className="text-[10px] font-medium text-muted-foreground">{seg.edit_history.length} edit{seg.edit_history.length > 1 ? "s" : ""}</label>
        </div>
      )}
    </div>
  );
}

// ─── Global Style Panel ──────────────────────────────────

function GlobalStylePanel({
  timeline, onUpdate, onOutputUpdate, onClose,
}: { timeline: any; onUpdate: (u: any) => void; onOutputUpdate: (u: any) => void; onClose: () => void; }) {
  const style = timeline.global_style || {};
  const output = timeline.output || {};

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Palette className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-semibold">Global Style</span>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-accent text-muted-foreground text-xs">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium">Resolution</label>
          <select value={output.resolution || "1920x1080"} onChange={(e) => onOutputUpdate({ resolution: e.target.value })}
            className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
            <option value="1920x1080">1080p (1920×1080)</option>
            <option value="3840x2160">4K (3840×2160)</option>
            <option value="1280x720">720p (1280×720)</option>
            <option value="1080x1920">Vertical 1080p (TikTok/Reels)</option>
            <option value="1080x1080">Square (1080×1080)</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">FPS</label>
            <select value={output.fps || 30} onChange={(e) => onOutputUpdate({ fps: parseInt(e.target.value) })}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
              <option value={24}>24 fps</option>
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Codec</label>
            <select value={output.codec || "libx264"} onChange={(e) => onOutputUpdate({ codec: e.target.value })}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
              <option value="libx264">H.264</option>
              <option value="libx265">H.265 (HEVC)</option>
            </select>
          </div>
        </div>

        <div className="border-t border-border pt-3 space-y-3">
          <h4 className="text-xs font-semibold">Default Caption Style</h4>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Font</label>
            <select value={style.caption_font || "Inter"} onChange={(e) => onUpdate({ caption_font: e.target.value })}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
              <option value="Inter">Inter</option>
              <option value="Arial">Arial</option>
              <option value="Georgia">Georgia</option>
              <option value="Courier New">Courier New</option>
              <option value="Impact">Impact</option>
              <option value="system-ui">System UI</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Size: {style.caption_size || 48}px</label>
            <input type="range" min={16} max={120} value={style.caption_size || 48}
              onChange={(e) => onUpdate({ caption_size: parseInt(e.target.value) })} className="w-full h-1.5 accent-primary" />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Color</label>
            <div className="flex gap-2">
              <input type="color" value={style.caption_color || "#FFFFFF"} onChange={(e) => onUpdate({ caption_color: e.target.value })}
                className="h-8 w-10 rounded border border-border cursor-pointer" />
              <Input value={style.caption_color || "#FFFFFF"} onChange={(e) => onUpdate({ caption_color: e.target.value })} className="text-xs h-8" />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Background</label>
            <select value={style.caption_bg || "rgba(0,0,0,0.5)"} onChange={(e) => onUpdate({ caption_bg: e.target.value })}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
              <option value="rgba(0,0,0,0.7)">Dark (70%)</option>
              <option value="rgba(0,0,0,0.5)">Medium (50%)</option>
              <option value="rgba(0,0,0,0.3)">Light (30%)</option>
              <option value="rgba(0,0,0,0)">None</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Position</label>
            <select value={style.caption_position || "bottom-center"} onChange={(e) => onUpdate({ caption_position: e.target.value })}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs">
              <option value="bottom-center">Bottom Center</option>
              <option value="top-center">Top Center</option>
              <option value="center">Center</option>
            </select>
          </div>
        </div>

        <div className="border-t border-border pt-3 space-y-3">
          <h4 className="text-xs font-semibold">Default Transition</h4>
          <div className="grid grid-cols-2 gap-2">
            <select value={style.default_transition || "fade"} onChange={(e) => onUpdate({ default_transition: e.target.value })}
              className="h-8 rounded border border-input bg-background px-2 text-xs">
              <option value="none">None</option>
              <option value="fade">Fade</option>
              <option value="slide-left">Slide Left</option>
              <option value="slide-right">Slide Right</option>
              <option value="zoom">Zoom</option>
              <option value="dissolve">Dissolve</option>
            </select>
            <Input type="number" step={50} min={0} max={2000} value={style.transition_duration_ms || 300}
              onChange={(e) => onUpdate({ transition_duration_ms: parseInt(e.target.value) || 300 })} className="text-xs h-8" placeholder="Duration (ms)" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── AI Panel ────────────────────────────────────────────

function AIPanel({ messages, input, setInput, loading, onSend, chatRef, onClose }: any) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-semibold">AI Copilot</span>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-accent text-muted-foreground text-xs">×</button>
      </div>
      <div ref={chatRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 && (
          <div className="text-xs text-muted-foreground space-y-3">
            <p className="font-medium">Commands you can try:</p>
            <div className="grid gap-1">
              {[
                "Replace clip at 0:05 with a sunset",
                "Make all captions yellow and bigger",
                "Add fade transitions everywhere",
                "Add text overlay 'Subscribe!' at 0:10",
                "Enable Ken Burns on all images",
                "Change transition to slide-left",
                "Remove all text overlays",
                "Make captions word-by-word",
              ].map((cmd) => (
                <button key={cmd} onClick={() => setInput(cmd)}
                  className="text-left text-[10px] px-2 py-1.5 rounded bg-secondary/50 hover:bg-secondary transition text-foreground">
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((msg: any, i: number) => (
          <div key={i} className={`flex gap-2 ${msg.role === "user" ? "flex-row-reverse" : ""}`}>
            <div className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${msg.role === "user" ? "bg-primary" : "bg-secondary"}`}>
              {msg.role === "user" ? <User className="h-2.5 w-2.5" /> : <Bot className="h-2.5 w-2.5" />}
            </div>
            <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs ${msg.role === "user" ? "bg-primary text-white" : "bg-secondary"}`}>
              <p className="whitespace-pre-wrap">{msg.content}</p>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex gap-2">
            <div className="w-5 h-5 rounded-full bg-secondary flex items-center justify-center"><Bot className="h-2.5 w-2.5" /></div>
            <div className="bg-secondary rounded-lg px-2.5 py-1.5"><Loader2 className="h-3 w-3 animate-spin" /></div>
          </div>
        )}
      </div>
      <div className="p-3 border-t border-border">
        <div className="flex gap-1.5">
          <Input value={input} onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSend(); } }}
            placeholder="Tell me what to change..." disabled={loading} className="text-xs h-8" />
          <Button size="icon" className="h-8 w-8" onClick={onSend} disabled={loading || !input.trim()}>
            <Send className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
