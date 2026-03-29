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
} from "lucide-react";

function fmt(s: number) {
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
  } = useEditorStore();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showAI, setShowAI] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [renderProgress, setRenderProgress] = useState<number | null>(null);
  const [downloadReady, setDownloadReady] = useState(false);
  const [muted, setMuted] = useState(false);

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

  // Sync currentTime from audio element every 100ms while playing
  useEffect(() => {
    if (!isPlaying) return;
    const iv = setInterval(() => {
      if (audioRef.current && !audioRef.current.paused) {
        setCurrentTime(audioRef.current.currentTime);
      }
    }, 100);
    return () => clearInterval(iv);
  }, [isPlaying]);

  // Auto-scroll chat
  useEffect(() => {
    chatRef.current?.scrollTo(0, chatRef.current.scrollHeight);
  }, [agentMessages]);

  // Toggle playback — audio element is the master clock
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

  // Seek to a specific time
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

  // Download rendered video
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
      {/* Hidden audio element — master clock for all playback */}
      <audio
        ref={audioRef}
        src={audioUrl}
        muted={muted}
        preload="auto"
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />

      {/* Top Bar */}
      <header className="flex h-12 items-center justify-between border-b border-border px-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/projects">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <Film className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium truncate max-w-[120px]">{timeline.project_id?.slice(0, 8)}</span>
          <Badge variant="secondary" className="text-xs">
            v{timeline.version}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setShowAI(!showAI)}>
            <MessageSquare className="h-4 w-4 mr-1" />
            AI
          </Button>
          <Button variant="ghost" size="sm" onClick={handleSave} disabled={saving}>
            <Save className="h-4 w-4 mr-1" />
            {saving ? "..." : "Save"}
          </Button>
          {downloadReady ? (
            <Button size="sm" onClick={handleDownload} className="bg-green-600 hover:bg-green-700">
              <CheckCircle className="h-4 w-4 mr-1" />
              Download
            </Button>
          ) : (
            <Button size="sm" onClick={handleRender} disabled={renderProgress !== null}>
              <Download className="h-4 w-4 mr-1" />
              {renderProgress !== null ? `${renderProgress}%` : "Export"}
            </Button>
          )}
        </div>
      </header>

      {/* Render Progress Bar */}
      {renderProgress !== null && (
        <div className="h-1 bg-secondary flex-shrink-0">
          <div className="h-full bg-primary transition-all duration-300" style={{ width: `${renderProgress}%` }} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-1 flex-col min-w-0">
          {/* Preview */}
          <div className="flex-1 flex items-center justify-center bg-black/50 p-4 min-h-0">
            <div
              className="relative bg-black rounded-lg overflow-hidden shadow-2xl w-full"
              style={{ aspectRatio: "16/9", maxHeight: "55vh" }}
            >
              <PreviewPlayer timeline={timeline} currentTime={currentTime} isPlaying={isPlaying} />
            </div>
          </div>

          {/* Playback Controls */}
          <div className="flex items-center justify-center gap-3 border-t border-border py-2 px-4 flex-shrink-0">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => seekTo(0)}>
              <SkipBack className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" className="h-10 w-10" onClick={togglePlayback}>
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => seekTo(currentTime + 5)}>
              <SkipForward className="h-4 w-4" />
            </Button>
            <span className="text-sm font-mono text-muted-foreground ml-2">
              {fmt(currentTime)} / {fmt(audioDuration)}
            </span>
            <Button variant="ghost" size="icon" className="h-8 w-8 ml-2" onClick={() => setMuted(!muted)}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
            <input
              type="range"
              min={0}
              max={audioDuration}
              value={currentTime}
              step={0.1}
              onChange={(e) => seekTo(parseFloat(e.target.value))}
              className="flex-1 max-w-xs h-1 accent-primary cursor-pointer"
            />
          </div>

          {/* Timeline */}
          <TimelinePanel
            timeline={timeline}
            currentTime={currentTime}
            audioDuration={audioDuration}
            selectedSegmentId={selectedSegmentId}
            zoom={zoom}
            setZoom={setZoom}
            onSeek={seekTo}
            onSelectSegment={selectSegment}
          />
        </div>

        {/* Right Panel */}
        {(selectedSeg || showAI) && (
          <div className="w-80 border-l border-border overflow-y-auto flex-shrink-0">
            {showAI ? (
              <AIPanel
                messages={agentMessages}
                input={aiInput}
                setInput={setAiInput}
                loading={aiLoading}
                onSend={handleAIChat}
                chatRef={chatRef}
                onClose={() => setShowAI(false)}
              />
            ) : selectedSeg ? (
              <PropertiesPanel
                seg={selectedSeg}
                timeline={timeline}
                onUpdate={(updates: any) => {
                  updateTimeline((t: any) => ({
                    ...t,
                    version: t.version + 1,
                    segments: t.segments.map((s: any) =>
                      s.id === selectedSeg.id
                        ? {
                            ...s,
                            ...updates,
                            edit_history: [
                              ...(s.edit_history || []),
                              {
                                version: t.version + 1,
                                tool: "manual",
                                prompt: "manual edit",
                                timestamp: new Date().toISOString(),
                              },
                            ],
                          }
                        : s,
                    ),
                  }));
                }}
                onDelete={() => {
                  updateTimeline((t: any) => ({
                    ...t,
                    version: t.version + 1,
                    segments: t.segments.filter((s: any) => s.id !== selectedSeg.id),
                  }));
                  selectSegment(null);
                }}
              />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Preview Player (Video/Image + Captions) ────────────

function PreviewPlayer({
  timeline,
  currentTime,
  isPlaying,
}: {
  timeline: any;
  currentTime: number;
  isPlaying: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [activeSegId, setActiveSegId] = useState("");
  const [videoError, setVideoError] = useState(false);

  const seg = useMemo(() => {
    return timeline.segments?.find((s: any) => currentTime >= s.start_sec && currentTime < s.end_sec) || null;
  }, [timeline.segments, currentTime]);

  // When segment changes, load new clip
  useEffect(() => {
    if (!seg) return;
    if (seg.id !== activeSegId) {
      setActiveSegId(seg.id);
      setVideoError(false);
      if (seg.clip?.type === "video" && videoRef.current) {
        const url = getMediaUrl(seg.clip.local_path);
        if (url) {
          videoRef.current.src = url;
          videoRef.current.currentTime = 0;
          videoRef.current.load();
          if (isPlaying) videoRef.current.play().catch(() => {});
        }
      }
    }
  }, [seg?.id]);

  // Sync play/pause of video with audio
  useEffect(() => {
    if (!videoRef.current || !seg || seg.clip?.type !== "video" || videoError) return;
    if (isPlaying) videoRef.current.play().catch(() => {});
    else videoRef.current.pause();
  }, [isPlaying, seg?.clip?.type, videoError]);

  // No active segment
  if (!seg) {
    return (
      <div className="flex items-center justify-center w-full h-full" style={{ background: "#000" }}>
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
  const hasMedia = (isVideo && clipUrl && !videoError) || thumbnailUrl || clipUrl;

  return (
    <div className="relative w-full h-full bg-black" style={{ animation: "segFadeIn 0.3s ease" }} key={seg.id}>
      {/* Video or Image Clip */}
      {isVideo && clipUrl && !videoError ? (
        <video
          ref={videoRef}
          muted
          playsInline
          className="absolute inset-0 w-full h-full object-contain"
          onError={() => setVideoError(true)}
        />
      ) : thumbnailUrl || clipUrl ? (
        <img
          src={thumbnailUrl || clipUrl || ""}
          alt=""
          className="absolute inset-0 w-full h-full object-contain"
          style={kenBurns ? { animation: `kenBurns ${seg.duration_sec || 5}s ease-in-out forwards` } : undefined}
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-900 to-gray-800">
          <div className="text-center">
            <Film className="h-12 w-12 mx-auto mb-2 text-gray-600" />
            <p className="text-xs text-gray-500">No clip — {seg.clip?.search_query || "searching..."}</p>
          </div>
        </div>
      )}

      {/* Text Overlays (key concept emphasis) */}
      <TextOverlayDisplay overlays={seg.overlays} currentTime={currentTime} />

      {/* Caption Overlay */}
      <CaptionOverlay seg={seg} currentTime={currentTime} globalStyle={timeline.global_style} />
    </div>
  );
}

// ─── Text Overlay Display ────────────────────────────────

function TextOverlayDisplay({ overlays, currentTime }: { overlays: any[]; currentTime: number }) {
  if (!overlays?.length) return null;

  const active = overlays.filter(
    (o: any) => o.type === "text" && currentTime >= o.start_sec && currentTime < o.end_sec,
  );
  if (active.length === 0) return null;

  return (
    <>
      {active.map((o: any) => (
        <div
          key={o.id}
          className="absolute top-[20%] left-1/2 -translate-x-1/2 text-center z-10"
          style={{
            color: o.style?.color || "#FFFFFF",
            fontSize: `${(o.style?.fontSize || 64) / 2.5}px`,
            fontWeight: o.style?.fontWeight || "bold",
            backgroundColor: o.style?.background || "rgba(0,0,0,0.7)",
            padding: o.style?.padding || "12px 24px",
            borderRadius: o.style?.borderRadius || "8px",
            animation: "scaleIn 0.25s ease-out",
            letterSpacing: "2px",
          }}
        >
          {o.text}
        </div>
      ))}
    </>
  );
}

// ─── Caption Overlay ─────────────────────────────────────

function CaptionOverlay({ seg, currentTime, globalStyle }: { seg: any; currentTime: number; globalStyle: any }) {
  if (!seg?.caption?.enabled || seg.caption.mode === "none") return null;

  const captionColor = seg.caption?.style_override?.caption_color || globalStyle?.caption_color || "#FFFFFF";
  const captionSize = seg.caption?.style_override?.caption_size || globalStyle?.caption_size || 48;
  const captionBg = seg.caption?.style_override?.caption_bg || globalStyle?.caption_bg || "rgba(0,0,0,0.55)";

  if (seg.caption.mode === "word-by-word" && seg.transcript?.words?.length) {
    const activeWord = seg.transcript.words.find((w: any) => currentTime >= w.t && currentTime < w.end);
    if (!activeWord) return null;

    return (
      <div
        className="absolute bottom-[12%] left-1/2 -translate-x-1/2 text-center"
        key={activeWord.word + activeWord.t}
        style={{
          color: captionColor,
          fontSize: `${captionSize / 2.5}px`,
          fontWeight: "bold",
          backgroundColor: captionBg,
          padding: "6px 16px",
          borderRadius: "8px",
          maxWidth: "85%",
          animation: "scaleIn 0.15s ease-out",
        }}
      >
        {activeWord.word}
      </div>
    );
  }

  // Full line mode
  return (
    <div
      className="absolute bottom-[12%] left-1/2 -translate-x-1/2 text-center"
      style={{
        color: captionColor,
        fontSize: `${captionSize / 3}px`,
        fontWeight: "bold",
        backgroundColor: captionBg,
        padding: "4px 12px",
        borderRadius: "6px",
        maxWidth: "80%",
      }}
    >
      {seg.transcript?.text || ""}
    </div>
  );
}

// ─── Timing Editor (uses local state so typing works) ────

function TimingEditor({ seg, onUpdate }: { seg: any; onUpdate: (u: any) => void }) {
  const [startVal, setStartVal] = useState(String(seg.start_sec ?? 0));
  const [endVal, setEndVal] = useState(String(seg.end_sec ?? 0));
  const [durVal, setDurVal] = useState(String(seg.duration_sec ?? 0));

  // Sync from parent when segment changes
  useEffect(() => {
    setStartVal(String(seg.start_sec ?? 0));
    setEndVal(String(seg.end_sec ?? 0));
    setDurVal(String(seg.duration_sec ?? 0));
  }, [seg.id, seg.start_sec, seg.end_sec, seg.duration_sec]);

  const commitStart = () => {
    const v = parseFloat(startVal);
    if (!isNaN(v) && v >= 0 && v < (parseFloat(endVal) || seg.end_sec)) {
      onUpdate({ start_sec: v, duration_sec: (parseFloat(endVal) || seg.end_sec) - v });
    } else {
      setStartVal(String(seg.start_sec ?? 0));
    }
  };
  const commitEnd = () => {
    const v = parseFloat(endVal);
    if (!isNaN(v) && v > (parseFloat(startVal) || seg.start_sec)) {
      onUpdate({ end_sec: v, duration_sec: v - (parseFloat(startVal) || seg.start_sec) });
    } else {
      setEndVal(String(seg.end_sec ?? 0));
    }
  };
  const commitDur = () => {
    const v = parseFloat(durVal);
    if (!isNaN(v) && v > 0) {
      const s = parseFloat(startVal) || seg.start_sec;
      onUpdate({ end_sec: s + v, duration_sec: v });
    } else {
      setDurVal(String(seg.duration_sec ?? 0));
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium">Timing</label>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] text-muted-foreground">Start (s)</label>
          <Input
            type="text"
            inputMode="decimal"
            value={startVal}
            onChange={(e) => setStartVal(e.target.value)}
            onBlur={commitStart}
            onKeyDown={(e) => e.key === "Enter" && commitStart()}
            className="text-xs h-8"
          />
        </div>
        <div>
          <label className="text-[10px] text-muted-foreground">End (s)</label>
          <Input
            type="text"
            inputMode="decimal"
            value={endVal}
            onChange={(e) => setEndVal(e.target.value)}
            onBlur={commitEnd}
            onKeyDown={(e) => e.key === "Enter" && commitEnd()}
            className="text-xs h-8"
          />
        </div>
        <div>
          <label className="text-[10px] text-muted-foreground">Duration</label>
          <Input
            type="text"
            inputMode="decimal"
            value={durVal}
            onChange={(e) => setDurVal(e.target.value)}
            onBlur={commitDur}
            onKeyDown={(e) => e.key === "Enter" && commitDur()}
            className="text-xs h-8"
          />
        </div>
      </div>
    </div>
  );
}

// ─── Timeline Panel ──────────────────────────────────────

function TimelinePanel({
  timeline,
  currentTime,
  audioDuration,
  selectedSegmentId,
  zoom,
  setZoom,
  onSeek,
  onSelectSegment,
}: {
  timeline: any;
  currentTime: number;
  audioDuration: number;
  selectedSegmentId: string | null;
  zoom: number;
  setZoom: (z: number) => void;
  onSeek: (time: number) => void;
  onSelectSegment: (id: string | null) => void;
}) {
  const handleTrackClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const ratio = x / rect.width;
      onSeek(ratio * audioDuration);
    },
    [audioDuration, onSeek],
  );

  return (
    <div className="border-t border-border bg-[#12121a] flex-shrink-0">
      <div className="flex items-center justify-between px-4 py-1 border-b border-border/30">
        <span className="text-xs text-muted-foreground font-medium">Timeline</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setZoom(zoom - 10)}>
            <ZoomOut className="h-3 w-3" />
          </Button>
          <span className="text-xs text-muted-foreground w-10 text-center">{zoom}%</span>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setZoom(zoom + 10)}>
            <ZoomIn className="h-3 w-3" />
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto" style={{ maxHeight: "220px" }}>
        <div style={{ minWidth: `${Math.max(100, (audioDuration * zoom) / 10)}px` }}>
          {/* Ruler */}
          <div className="flex h-6 border-b border-border/30">
            <div className="flex-shrink-0 w-20 border-r border-border/30" />
            <div className="flex-1 flex cursor-pointer" onClick={handleTrackClick}>
              {Array.from({ length: Math.ceil(audioDuration + 1) }).map((_, i) => (
                <div
                  key={i}
                  className="flex-shrink-0 border-r border-border/20 text-[10px] text-muted-foreground pl-1"
                  style={{ width: `${zoom / 10}px` }}
                >
                  {i % 5 === 0 ? fmt(i) : ""}
                </div>
              ))}
            </div>
          </div>

          {/* Audio track */}
          <div className="flex h-12 border-b border-border/30">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[10px] text-muted-foreground">
              🎵 Audio
            </div>
            <div className="relative flex-1 h-full cursor-pointer" onClick={handleTrackClick}>
              <div className="absolute top-1.5 bottom-1.5 left-0 right-0 rounded bg-emerald-500/60 border border-emerald-400/30">
                <div className="flex items-center h-full px-0.5 gap-px overflow-hidden">
                  {Array.from({ length: 80 }).map((_, i) => (
                    <div
                      key={i}
                      className="flex-1 bg-emerald-300/60 rounded-sm min-w-[1px]"
                      style={{ height: `${20 + Math.sin(i * 0.7) * 30 + Math.cos(i * 1.3) * 20}%` }}
                    />
                  ))}
                </div>
              </div>
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none"
                style={{ left: `${(currentTime / audioDuration) * 100}%` }}
              >
                <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-red-500 rotate-45 rounded-sm" />
              </div>
            </div>
          </div>

          {/* Clips track */}
          <div className="flex h-14 border-b border-border/30">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[10px] text-muted-foreground">
              📹 Clips
            </div>
            <div className="relative flex-1 h-full cursor-pointer" onClick={handleTrackClick}>
              {(timeline.segments || []).map((seg: any) => {
                const left = (seg.start_sec / audioDuration) * 100;
                const width = (seg.duration_sec / audioDuration) * 100;
                const isSelected = seg.id === selectedSegmentId;
                return (
                  <div
                    key={seg.id}
                    className={`absolute top-1.5 bottom-1.5 rounded border cursor-pointer overflow-hidden transition-all
                      ${isSelected ? "ring-2 ring-blue-300 bg-blue-500/80 border-blue-400/50 z-10" : "bg-blue-500/60 border-blue-400/30 hover:brightness-110"}`}
                    style={{ left: `${left}%`, width: `${width}%`, minWidth: "4px" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSegment(seg.id);
                    }}
                  >
                    {seg.clip?.thumbnail_url && (
                      <img
                        src={seg.clip.thumbnail_url}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-30"
                      />
                    )}
                    <div className="relative z-10 flex items-center h-full px-1.5">
                      <span className="text-[10px] text-white/90 truncate">
                        {seg.clip?.type === "video" ? "🎬" : "🖼️"} {seg.transcript?.text?.slice(0, 12)}
                      </span>
                    </div>
                  </div>
                );
              })}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none"
                style={{ left: `${(currentTime / audioDuration) * 100}%` }}
              />
            </div>
          </div>

          {/* Text track */}
          <div className="flex h-14">
            <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[10px] text-muted-foreground">
              📝 Text
            </div>
            <div className="relative flex-1 h-full cursor-pointer" onClick={handleTrackClick}>
              {(timeline.segments || []).map((seg: any) => {
                const left = (seg.start_sec / audioDuration) * 100;
                const width = (seg.duration_sec / audioDuration) * 100;
                const isSelected = seg.id === selectedSegmentId;
                return (
                  <div
                    key={seg.id}
                    className={`absolute top-1.5 bottom-1.5 rounded border cursor-pointer overflow-hidden transition-all
                      ${isSelected ? "ring-2 ring-amber-300 bg-amber-500/80 border-amber-400/50 z-10" : "bg-amber-500/60 border-amber-400/30 hover:brightness-110"}`}
                    style={{ left: `${left}%`, width: `${width}%`, minWidth: "4px" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSegment(seg.id);
                    }}
                  >
                    <div className="relative z-10 flex items-center h-full px-1.5">
                      <span className="text-[10px] text-white/90 truncate">{seg.transcript?.text?.slice(0, 15)}</span>
                    </div>
                  </div>
                );
              })}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none"
                style={{ left: `${(currentTime / audioDuration) * 100}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Properties Panel ────────────────────────────────────

function PropertiesPanel({
  seg,
  timeline,
  onUpdate,
  onDelete,
}: {
  seg: any;
  timeline: any;
  onUpdate: (u: any) => void;
  onDelete: () => void;
}) {
  const clipUrl = getMediaUrl(seg.clip?.local_path);
  const thumbnailUrl = seg.clip?.thumbnail_url;

  return (
    <div className="p-4 space-y-4">
      <div>
        <h3 className="font-semibold text-sm mb-1">📹 {seg.clip?.type === "video" ? "Video" : "Image"} Clip</h3>
        <p className="text-xs text-muted-foreground">
          {fmt(seg.start_sec)} — {fmt(seg.end_sec)} ({seg.duration_sec?.toFixed(1)}s)
        </p>
        {seg.clip?.search_query && (
          <p className="text-[10px] text-muted-foreground mt-0.5">Search: &quot;{seg.clip.search_query}&quot;</p>
        )}
      </div>

      {(thumbnailUrl || clipUrl) && (
        <div className="rounded-lg overflow-hidden border border-border">
          {seg.clip?.type === "video" && clipUrl ? (
            <video
              src={clipUrl}
              muted
              playsInline
              className="w-full h-24 object-cover"
              onMouseEnter={(e) => (e.target as HTMLVideoElement).play()}
              onMouseLeave={(e) => {
                const v = e.target as HTMLVideoElement;
                v.pause();
                v.currentTime = 0;
              }}
            />
          ) : (
            <img src={thumbnailUrl || clipUrl || ""} alt="" className="w-full h-24 object-cover" />
          )}
        </div>
      )}

      {/* Duration / Timing */}
      <TimingEditor seg={seg} onUpdate={onUpdate} />

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Transition</label>
        <select
          value={seg.transition_in?.type || "fade"}
          onChange={(e) =>
            onUpdate({ transition_in: { type: e.target.value, duration_ms: seg.transition_in?.duration_ms || 300 } })
          }
          className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
        >
          <option value="none">None</option>
          <option value="fade">Fade</option>
          <option value="slide-left">Slide Left</option>
          <option value="slide-right">Slide Right</option>
          <option value="zoom">Zoom</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Ken Burns Effect</label>
        <div className="flex gap-2">
          <select
            value={seg.ken_burns?.enabled ? "on" : "off"}
            onChange={(e) => onUpdate({ ken_burns: { ...seg.ken_burns, enabled: e.target.value === "on" } })}
            className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="off">Off</option>
            <option value="on">On</option>
          </select>
          {seg.ken_burns?.enabled && (
            <select
              value={seg.ken_burns?.direction || "center"}
              onChange={(e) => onUpdate({ ken_burns: { ...seg.ken_burns, direction: e.target.value } })}
              className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="center">Center</option>
              <option value="top-left">Top Left</option>
              <option value="top-right">Top Right</option>
              <option value="bottom-left">Bottom Left</option>
              <option value="bottom-right">Bottom Right</option>
            </select>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Mode</label>
        <select
          value={seg.caption?.mode || "word-by-word"}
          onChange={(e) => onUpdate({ caption: { ...seg.caption, mode: e.target.value } })}
          className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
        >
          <option value="word-by-word">Word by Word</option>
          <option value="full-line">Full Line</option>
          <option value="none">None</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Text</label>
        <Textarea
          value={seg.transcript?.text || ""}
          onChange={(e) => onUpdate({ transcript: { ...seg.transcript, text: e.target.value } })}
          rows={2}
          className="text-sm"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Color</label>
        <div className="flex gap-2">
          <input
            type="color"
            value={seg.caption?.style_override?.caption_color || "#FFFFFF"}
            onChange={(e) =>
              onUpdate({
                caption: {
                  ...seg.caption,
                  style_override: { ...seg.caption?.style_override, caption_color: e.target.value },
                },
              })
            }
            className="h-9 w-12 rounded border border-border cursor-pointer"
          />
          <Input
            value={seg.caption?.style_override?.caption_color || "#FFFFFF"}
            onChange={(e) =>
              onUpdate({
                caption: {
                  ...seg.caption,
                  style_override: { ...seg.caption?.style_override, caption_color: e.target.value },
                },
              })
            }
            className="text-xs"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Background</label>
        <Input
          value={seg.caption?.style_override?.caption_bg || timeline?.global_style?.caption_bg || "rgba(0,0,0,0.5)"}
          onChange={(e) =>
            onUpdate({
              caption: {
                ...seg.caption,
                style_override: { ...seg.caption?.style_override, caption_bg: e.target.value },
              },
            })
          }
          className="text-xs"
          placeholder="rgba(0,0,0,0.5)"
        />
      </div>

      {seg.clip?.search_alternatives?.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium">Alternative Clips ({seg.clip.search_alternatives.length})</label>
          <div className="flex gap-1 flex-wrap">
            {seg.clip.search_alternatives.map((alt: any, i: number) => (
              <button
                key={i}
                onClick={() =>
                  onUpdate({
                    clip: {
                      ...seg.clip,
                      asset_id: alt.asset_id,
                      local_path: alt.local_path,
                      thumbnail_url: alt.thumbnail_url,
                      type: alt.type,
                    },
                  })
                }
                className="rounded overflow-hidden border border-border hover:border-primary transition-colors"
              >
                <img src={alt.thumbnail_url} alt="" className="w-16 h-10 object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}

      {seg.edit_history?.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium">Edit History ({seg.edit_history.length})</label>
          <div className="text-[10px] text-muted-foreground space-y-0.5 max-h-20 overflow-y-auto">
            {seg.edit_history.slice(-5).map((h: any, i: number) => (
              <div key={i}>
                {h.tool} — v{h.version}
              </div>
            ))}
          </div>
        </div>
      )}

      <Button variant="destructive" size="sm" className="w-full" onClick={onDelete}>
        <Trash2 className="h-4 w-4 mr-1" />
        Delete Segment
      </Button>
    </div>
  );
}

// ─── AI Panel ────────────────────────────────────────────

function AIPanel({ messages, input, setInput, loading, onSend, chatRef, onClose }: any) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">AI Copilot</span>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-accent text-muted-foreground">
          ×
        </button>
      </div>
      <div ref={chatRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 && (
          <div className="text-sm text-muted-foreground">
            <p className="mb-2">Try commands like:</p>
            <ul className="space-y-1 text-xs">
              <li>• &quot;Replace the clip at 0:05 with a sunset&quot;</li>
              <li>• &quot;Make all captions yellow&quot;</li>
              <li>• &quot;Add fade transitions everywhere&quot;</li>
              <li>• &quot;Change text at 0:15 to Subscribe&quot;</li>
              <li>• &quot;Enable Ken Burns on all images&quot;</li>
            </ul>
          </div>
        )}
        {messages.map((msg: any, i: number) => (
          <div key={i} className={`flex gap-2 ${msg.role === "user" ? "flex-row-reverse" : ""}`}>
            <div
              className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${msg.role === "user" ? "bg-primary" : "bg-secondary"}`}
            >
              {msg.role === "user" ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
            </div>
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${msg.role === "user" ? "bg-primary text-white" : "bg-secondary"}`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex gap-2">
            <div className="w-6 h-6 rounded-full bg-secondary flex items-center justify-center">
              <Bot className="h-3 w-3" />
            </div>
            <div className="bg-secondary rounded-lg px-3 py-2">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          </div>
        )}
      </div>
      <div className="p-3 border-t border-border">
        <div className="flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            placeholder="Tell me what to change..."
            disabled={loading}
            className="text-sm"
          />
          <Button size="icon" onClick={onSend} disabled={loading || !input.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
