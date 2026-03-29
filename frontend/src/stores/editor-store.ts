import { create } from "zustand";

interface EditorState {
  timeline: any | null;
  currentTime: number;
  isPlaying: boolean;
  selectedSegmentId: string | null;
  zoom: number;
  agentMessages: { role: string; content: string }[];
  playbackRate: number;
  volume: number;
  snapToGrid: boolean;
  showWaveform: boolean;
  activeTrack: string;
  clipboard: any | null;
  undoStack: any[];
  redoStack: any[];
  isDragging: boolean;
  dragSegmentId: string | null;
  dragType: "move" | "resize-start" | "resize-end" | null;

  setTimeline: (t: any) => void;
  updateTimeline: (fn: (t: any) => any) => void;
  setCurrentTime: (t: number | ((prev: number) => number)) => void;
  setIsPlaying: (p: boolean) => void;
  selectSegment: (id: string | null) => void;
  setZoom: (z: number) => void;
  addAgentMessage: (msg: { role: string; content: string }) => void;
  setPlaybackRate: (r: number) => void;
  setVolume: (v: number) => void;
  toggleSnapToGrid: () => void;
  toggleWaveform: () => void;
  setActiveTrack: (t: string) => void;
  copySegment: (seg: any) => void;
  pasteSegment: (atTime: number) => void;
  splitSegment: (segId: string, atTime: number) => void;
  mergeSegments: (segId1: string, segId2: string) => void;
  duplicateSegment: (segId: string) => void;
  reorderSegment: (segId: string, newIndex: number) => void;
  setDragging: (
    isDragging: boolean,
    segId?: string | null,
    type?: "move" | "resize-start" | "resize-end" | null,
  ) => void;
  undo: () => void;
  redo: () => void;
}

let idCounter = 0;
function genId() {
  return `seg_${Date.now()}_${++idCounter}`;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  timeline: null,
  currentTime: 0,
  isPlaying: false,
  selectedSegmentId: null,
  zoom: 60,
  agentMessages: [],
  playbackRate: 1,
  volume: 1,
  snapToGrid: true,
  showWaveform: true,
  activeTrack: "clips",
  clipboard: null,
  undoStack: [],
  redoStack: [],
  isDragging: false,
  dragSegmentId: null,
  dragType: null,

  setTimeline: (timeline) => set({ timeline, undoStack: [], redoStack: [] }),

  updateTimeline: (fn) =>
    set((s) => {
      if (!s.timeline) return {};
      const prev = JSON.parse(JSON.stringify(s.timeline));
      const next = fn(s.timeline);
      if (!next) return {};
      return {
        timeline: next,
        undoStack: [...s.undoStack.slice(-49), prev],
        redoStack: [],
      };
    }),

  setCurrentTime: (t) => set((s) => ({ currentTime: typeof t === "function" ? t(s.currentTime) : t })),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  selectSegment: (selectedSegmentId) => set({ selectedSegmentId }),
  setZoom: (zoom) => set({ zoom: Math.max(10, Math.min(400, zoom)) }),

  addAgentMessage: (msg) => set((s) => ({ agentMessages: [...s.agentMessages, msg] })),

  setPlaybackRate: (playbackRate) => set({ playbackRate: Math.max(0.25, Math.min(4, playbackRate)) }),
  setVolume: (volume) => set({ volume: Math.max(0, Math.min(1, volume)) }),
  toggleSnapToGrid: () => set((s) => ({ snapToGrid: !s.snapToGrid })),
  toggleWaveform: () => set((s) => ({ showWaveform: !s.showWaveform })),
  setActiveTrack: (activeTrack) => set({ activeTrack }),

  copySegment: (seg) => set({ clipboard: JSON.parse(JSON.stringify(seg)) }),

  pasteSegment: (atTime) =>
    set((s) => {
      if (!s.clipboard || !s.timeline) return {};
      const prev = JSON.parse(JSON.stringify(s.timeline));
      const pasted = JSON.parse(JSON.stringify(s.clipboard));
      const dur = pasted.duration_sec;
      pasted.id = genId();
      pasted.start_sec = atTime;
      pasted.end_sec = atTime + dur;
      pasted.edit_history = [];
      const segments = [...s.timeline.segments, pasted].sort((a: any, b: any) => a.start_sec - b.start_sec);
      return {
        timeline: { ...s.timeline, segments, version: s.timeline.version + 1 },
        undoStack: [...s.undoStack.slice(-49), prev],
        redoStack: [],
        selectedSegmentId: pasted.id,
      };
    }),

  splitSegment: (segId, atTime) =>
    set((s) => {
      if (!s.timeline) return {};
      const prev = JSON.parse(JSON.stringify(s.timeline));
      const segments = s.timeline.segments.map((seg: any) => seg);
      const idx = segments.findIndex((seg: any) => seg.id === segId);
      if (idx === -1) return {};
      const seg = JSON.parse(JSON.stringify(segments[idx]));
      if (atTime <= seg.start_sec || atTime >= seg.end_sec) return {};

      const seg1 = { ...seg, end_sec: atTime, duration_sec: atTime - seg.start_sec };
      const seg2 = {
        ...JSON.parse(JSON.stringify(seg)),
        id: genId(),
        start_sec: atTime,
        duration_sec: seg.end_sec - atTime,
        transition_in: { type: "none", duration_ms: 0 },
      };
      // Split words between the two segments
      if (seg.transcript?.words) {
        seg1.transcript = { ...seg1.transcript, words: seg.transcript.words.filter((w: any) => w.end <= atTime) };
        seg1.transcript.text = seg1.transcript.words.map((w: any) => w.word).join(" ");
        seg2.transcript = { ...seg2.transcript, words: seg.transcript.words.filter((w: any) => w.t >= atTime) };
        seg2.transcript.text = seg2.transcript.words.map((w: any) => w.word).join(" ");
      }
      segments.splice(idx, 1, seg1, seg2);
      return {
        timeline: { ...s.timeline, segments, version: s.timeline.version + 1 },
        undoStack: [...s.undoStack.slice(-49), prev],
        redoStack: [],
      };
    }),

  mergeSegments: (segId1, segId2) =>
    set((s) => {
      if (!s.timeline) return {};
      const prev = JSON.parse(JSON.stringify(s.timeline));
      const segments = [...s.timeline.segments];
      const i1 = segments.findIndex((seg: any) => seg.id === segId1);
      const i2 = segments.findIndex((seg: any) => seg.id === segId2);
      if (i1 === -1 || i2 === -1) return {};
      const [first, second] = i1 < i2 ? [segments[i1], segments[i2]] : [segments[i2], segments[i1]];
      const merged = {
        ...first,
        end_sec: second.end_sec,
        duration_sec: second.end_sec - first.start_sec,
        transcript: {
          text: (first.transcript?.text || "") + " " + (second.transcript?.text || ""),
          words: [...(first.transcript?.words || []), ...(second.transcript?.words || [])],
        },
        overlays: [...(first.overlays || []), ...(second.overlays || [])],
      };
      const removeId = i1 < i2 ? segId2 : segId1;
      const newSegs = segments
        .filter((seg: any) => seg.id !== removeId)
        .map((seg: any) => (seg.id === merged.id ? merged : seg));
      return {
        timeline: { ...s.timeline, segments: newSegs, version: s.timeline.version + 1 },
        undoStack: [...s.undoStack.slice(-49), prev],
        redoStack: [],
        selectedSegmentId: merged.id,
      };
    }),

  duplicateSegment: (segId) =>
    set((s) => {
      if (!s.timeline) return {};
      const prev = JSON.parse(JSON.stringify(s.timeline));
      const seg = s.timeline.segments.find((seg: any) => seg.id === segId);
      if (!seg) return {};
      const dup = JSON.parse(JSON.stringify(seg));
      dup.id = genId();
      dup.start_sec = seg.end_sec;
      dup.end_sec = seg.end_sec + seg.duration_sec;
      dup.edit_history = [];
      const segments = [...s.timeline.segments];
      const idx = segments.findIndex((s: any) => s.id === segId);
      segments.splice(idx + 1, 0, dup);
      return {
        timeline: { ...s.timeline, segments, version: s.timeline.version + 1 },
        undoStack: [...s.undoStack.slice(-49), prev],
        redoStack: [],
        selectedSegmentId: dup.id,
      };
    }),

  reorderSegment: (segId, newIndex) =>
    set((s) => {
      if (!s.timeline) return {};
      const prev = JSON.parse(JSON.stringify(s.timeline));
      const segments = [...s.timeline.segments];
      const oldIdx = segments.findIndex((seg: any) => seg.id === segId);
      if (oldIdx === -1 || newIndex === oldIdx) return {};
      const [moved] = segments.splice(oldIdx, 1);
      segments.splice(newIndex, 0, moved);
      // Re-sequence timing
      let cursor = 0;
      for (const seg of segments) {
        seg.start_sec = cursor;
        seg.end_sec = cursor + seg.duration_sec;
        cursor = seg.end_sec;
      }
      return {
        timeline: { ...s.timeline, segments, version: s.timeline.version + 1 },
        undoStack: [...s.undoStack.slice(-49), prev],
        redoStack: [],
      };
    }),

  setDragging: (isDragging, segId = null, type = null) =>
    set({
      isDragging,
      dragSegmentId: segId,
      dragType: type,
    }),

  undo: () =>
    set((s) => {
      if (s.undoStack.length === 0) return {};
      const prev = s.undoStack[s.undoStack.length - 1];
      return {
        timeline: prev,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, JSON.parse(JSON.stringify(s.timeline))],
      };
    }),

  redo: () =>
    set((s) => {
      if (s.redoStack.length === 0) return {};
      const next = s.redoStack[s.redoStack.length - 1];
      return {
        timeline: next,
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack, JSON.parse(JSON.stringify(s.timeline))],
      };
    }),
}));
