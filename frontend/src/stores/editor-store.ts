import { create } from 'zustand';

interface EditorState {
  timeline: any | null;
  currentTime: number;
  isPlaying: boolean;
  selectedSegmentId: string | null;
  zoom: number;
  agentMessages: { role: string; content: string }[];

  setTimeline: (t: any) => void;
  updateTimeline: (fn: (t: any) => any) => void;
  setCurrentTime: (t: number | ((prev: number) => number)) => void;
  setIsPlaying: (p: boolean) => void;
  selectSegment: (id: string | null) => void;
  setZoom: (z: number) => void;
  addAgentMessage: (msg: { role: string; content: string }) => void;
  undo: () => void;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  timeline: null,
  currentTime: 0,
  isPlaying: false,
  selectedSegmentId: null,
  zoom: 60,
  agentMessages: [],

  setTimeline: (timeline) => set({ timeline }),

  updateTimeline: (fn) => set((s) => ({ timeline: s.timeline ? fn(s.timeline) : null })),

  setCurrentTime: (t) => set((s) => ({ currentTime: typeof t === 'function' ? t(s.currentTime) : t })),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  selectSegment: (selectedSegmentId) => set({ selectedSegmentId }),
  setZoom: (zoom) => set({ zoom: Math.max(20, Math.min(200, zoom)) }),

  addAgentMessage: (msg) => set((s) => ({ agentMessages: [...s.agentMessages, msg] })),

  undo: () => {
    const t = get().timeline;
    if (!t || t.version <= 1) return;
    // Will be handled by the page component
  },
}));
