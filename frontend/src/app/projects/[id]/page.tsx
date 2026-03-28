'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEditorStore } from '@/stores/editor-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import {
  Film, ArrowLeft, Play, Pause, SkipBack, SkipForward, Save, Download,
  ZoomIn, ZoomOut, MessageSquare, Loader2, Send, Bot, User, Trash2, Wand2, Type,
} from 'lucide-react';

function fmt(s: number) { const m = Math.floor(s / 60); const sec = Math.floor(s % 60); return `${m}:${sec.toString().padStart(2, '0')}`; }

export default function EditorPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const { timeline, setTimeline, updateTimeline, currentTime, setCurrentTime, isPlaying, setIsPlaying, selectedSegmentId, selectSegment, zoom, setZoom, agentMessages, addAgentMessage } = useEditorStore();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showAI, setShowAI] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.getProject(id).then(p => { if (p.timeline) setTimeline(p.timeline); }).catch(() => { toast.error('Failed to load'); router.push('/projects'); }).finally(() => setLoading(false));
  }, [id]);

  // Playback
  useEffect(() => {
    if (!isPlaying || !timeline) return;
    const iv = setInterval(() => {
      setCurrentTime((prev: number) => { const next = prev + 0.1; if (next >= (timeline.audio?.duration_sec || 60)) { setIsPlaying(false); return 0; } return next; });
    }, 100);
    return () => clearInterval(iv);
  }, [isPlaying]);

  // Auto-scroll chat
  useEffect(() => { chatRef.current?.scrollTo(0, chatRef.current.scrollHeight); }, [agentMessages]);

  const handleSave = useCallback(async () => {
    if (!timeline) return;
    setSaving(true);
    try { await api.saveTimeline(id, timeline); toast.success('Saved'); } catch { toast.error('Save failed'); } finally { setSaving(false); }
  }, [timeline, id]);

  useEffect(() => { const iv = setInterval(handleSave, 30000); return () => clearInterval(iv); }, [handleSave]);

  const handleRender = async () => { await handleSave(); await api.render(id); toast.success('Rendering started!'); };

  const handleAIChat = async () => {
    if (!aiInput.trim() || aiLoading) return;
    const msg = aiInput.trim();
    setAiInput('');
    addAgentMessage({ role: 'user', content: msg });
    setAiLoading(true);
    try {
      const res = await api.agentChat(id, msg);
      addAgentMessage({ role: 'assistant', content: res.message });
      if (res.timeline) setTimeline(res.timeline);
    } catch { addAgentMessage({ role: 'assistant', content: 'Error. Check MINIMAX_API_KEY.' }); }
    finally { setAiLoading(false); }
  };

  const selectedSeg = timeline?.segments?.find((s: any) => s.id === selectedSegmentId);

  if (loading) return <div className="flex h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  if (!timeline) return <div className="flex h-screen items-center justify-center flex-col gap-4"><p className="text-muted-foreground">No timeline</p><Button asChild><Link href="/projects">Back</Link></Button></div>;

  return (
    <div className="flex h-screen flex-col bg-background">
      {/* Top Bar */}
      <header className="flex h-12 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild><Link href="/projects"><ArrowLeft className="h-4 w-4" /></Link></Button>
          <Film className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">{timeline.project_id?.slice(0, 8)}</span>
          <Badge variant="secondary" className="text-xs">v{timeline.version}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setShowAI(!showAI)}><MessageSquare className="h-4 w-4 mr-1" />AI</Button>
          <Button variant="ghost" size="sm" onClick={handleSave} disabled={saving}><Save className="h-4 w-4 mr-1" />{saving ? '...' : 'Save'}</Button>
          <Button size="sm" onClick={handleRender}><Download className="h-4 w-4 mr-1" />Export</Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-1 flex-col">
          {/* Preview */}
          <div className="flex-1 flex items-center justify-center bg-black/50 p-4 min-h-0">
            <div className="relative bg-black rounded-lg overflow-hidden shadow-2xl" style={{ aspectRatio: '16/9', maxHeight: '55vh', maxWidth: '100%' }}>
              <PreviewCanvas timeline={timeline} currentTime={currentTime} />
            </div>
          </div>

          {/* Playback */}
          <div className="flex items-center justify-center gap-2 border-t border-border py-2">
            <Button variant="ghost" size="icon" onClick={() => setCurrentTime(0)}><SkipBack className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" onClick={() => setIsPlaying(!isPlaying)} className="h-10 w-10">{isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</Button>
            <Button variant="ghost" size="icon" onClick={() => setCurrentTime(Math.min(currentTime + 5, timeline.audio?.duration_sec || 60))}><SkipForward className="h-4 w-4" /></Button>
            <span className="text-sm font-mono text-muted-foreground ml-4">{fmt(currentTime)} / {fmt(timeline.audio?.duration_sec || 0)}</span>
          </div>

          {/* Timeline */}
          <div className="border-t border-border bg-[#12121a]">
            <div className="flex items-center justify-between px-4 py-1 border-b border-border/30">
              <span className="text-xs text-muted-foreground">Timeline</span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setZoom(zoom - 10)}><ZoomOut className="h-3 w-3" /></Button>
                <span className="text-xs text-muted-foreground w-10 text-center">{zoom}%</span>
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setZoom(zoom + 10)}><ZoomIn className="h-3 w-3" /></Button>
              </div>
            </div>
            <div className="overflow-x-auto" style={{ maxHeight: '200px' }}>
              <div style={{ minWidth: `${Math.max(100, (timeline.audio?.duration_sec || 60) * zoom / 10)}px` }}>
                {/* Ruler */}
                <div className="flex h-6 border-b border-border/30">
                  {Array.from({ length: Math.ceil((timeline.audio?.duration_sec || 60) + 1) }).map((_, i) => (
                    <div key={i} className="flex-shrink-0 border-r border-border/20 text-[10px] text-muted-foreground pl-1" style={{ width: `${zoom / 10}px` }}>{fmt(i)}</div>
                  ))}
                </div>

                {/* Audio track */}
                <div className="flex h-12 border-b border-border/30">
                  <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[10px] text-muted-foreground">🎵 Audio</div>
                  <div className="relative flex-1 h-full">
                    <div className="absolute top-1.5 bottom-1.5 left-0 right-0 rounded bg-emerald-500/60 border border-emerald-400/30" />
                  </div>
                </div>

                {/* Segments track */}
                <div className="flex h-14 border-b border-border/30">
                  <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[10px] text-muted-foreground">📹 Clips</div>
                  <div className="relative flex-1 h-full">
                    {(timeline.segments || []).map((seg: any) => {
                      const left = (seg.start_sec / (timeline.audio?.duration_sec || 60)) * 100;
                      const width = (seg.duration_sec / (timeline.audio?.duration_sec || 60)) * 100;
                      const isSelected = seg.id === selectedSegmentId;
                      return (
                        <div key={seg.id}
                          className={`absolute top-1.5 bottom-1.5 rounded border cursor-pointer overflow-hidden transition-all ${isSelected ? 'ring-2 ring-blue-300 bg-blue-500/80 border-blue-400/50' : 'bg-blue-500/60 border-blue-400/30 hover:brightness-110'}`}
                          style={{ left: `${left}%`, width: `${width}%`, minWidth: '4px' }}
                          onClick={() => selectSegment(seg.id)}
                        >
                          {seg.clip?.thumbnail_url && <img src={seg.clip.thumbnail_url} alt="" className="absolute inset-0 w-full h-full object-cover opacity-30" />}
                          <div className="relative z-10 flex items-center h-full px-1.5">
                            <span className="text-[10px] text-white/90 truncate">{seg.clip?.type === 'video' ? '🎬' : '🖼️'}</span>
                          </div>
                        </div>
                      );
                    })}
                    {/* Playhead */}
                    <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-20 pointer-events-none" style={{ left: `${(currentTime / (timeline.audio?.duration_sec || 60)) * 100}%` }}>
                      <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-red-500 rotate-45 rounded-sm" />
                    </div>
                  </div>
                </div>

                {/* Text track */}
                <div className="flex h-14">
                  <div className="flex-shrink-0 w-20 flex items-center px-2 border-r border-border/30 text-[10px] text-muted-foreground">📝 Text</div>
                  <div className="relative flex-1 h-full">
                    {(timeline.segments || []).map((seg: any) => {
                      const left = (seg.start_sec / (timeline.audio?.duration_sec || 60)) * 100;
                      const width = (seg.duration_sec / (timeline.audio?.duration_sec || 60)) * 100;
                      const isSelected = seg.id === selectedSegmentId;
                      return (
                        <div key={seg.id}
                          className={`absolute top-1.5 bottom-1.5 rounded border cursor-pointer overflow-hidden transition-all ${isSelected ? 'ring-2 ring-amber-300 bg-amber-500/80 border-amber-400/50' : 'bg-amber-500/60 border-amber-400/30 hover:brightness-110'}`}
                          style={{ left: `${left}%`, width: `${width}%`, minWidth: '4px' }}
                          onClick={() => selectSegment(seg.id)}
                        >
                          <div className="relative z-10 flex items-center h-full px-1.5">
                            <span className="text-[10px] text-white/90 truncate">{seg.transcript?.text?.slice(0, 15)}...</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Panel */}
        {(selectedSeg || showAI) && (
          <div className="w-80 border-l border-border overflow-y-auto">
            {showAI ? (
              <AIPanel messages={agentMessages} input={aiInput} setInput={setAiInput} loading={aiLoading} onSend={handleAIChat} chatRef={chatRef} onClose={() => setShowAI(false)} />
            ) : selectedSeg ? (
              <PropertiesPanel seg={selectedSeg} onUpdate={(updates: any) => {
                updateTimeline((t: any) => ({
                  ...t,
                  version: t.version + 1,
                  segments: t.segments.map((s: any) => s.id === selectedSeg.id ? { ...s, ...updates, edit_history: [...(s.edit_history || []), { version: t.version + 1, tool: 'manual', prompt: 'manual edit', timestamp: new Date().toISOString() }] } : s),
                }));
              }} onDelete={() => {
                updateTimeline((t: any) => ({ ...t, version: t.version + 1, segments: t.segments.filter((s: any) => s.id !== selectedSeg.id) }));
                selectSegment(null);
              }} />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Preview Canvas ──────────────────────────────────────

function PreviewCanvas({ timeline, currentTime }: { timeline: any; currentTime: number }) {
  const seg = timeline.segments?.find((s: any) => currentTime >= s.start_sec && currentTime <= s.end_sec);

  if (seg?.clip?.local_path || seg?.clip?.thumbnail_url) {
    return (
      <div className="relative w-full h-full" style={{ aspectRatio: '16/9' }}>
        <img src={seg.clip.thumbnail_url || ''} alt="" className="w-full h-full object-cover" />
        {seg.caption?.enabled && seg.transcript?.text && (
          <div className="absolute bottom-[10%] left-1/2 -translate-x-1/2 text-center px-4 py-2 rounded-lg" style={{
            color: seg.caption.style_override?.caption_color || timeline.global_style?.caption_color || '#FFF',
            fontSize: `${(seg.caption.style_override?.caption_size || timeline.global_style?.caption_size || 48) / 3}px`,
            fontWeight: 'bold',
            backgroundColor: seg.caption.style_override?.caption_bg || timeline.global_style?.caption_bg || 'rgba(0,0,0,0.55)',
            maxWidth: '80%',
          }}>
            {seg.transcript.text}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center text-muted-foreground" style={{ aspectRatio: '16/9', background: '#000' }}>
      <div className="text-center"><Film className="h-10 w-10 mx-auto mb-2 opacity-30" /><p className="text-sm">Preview</p></div>
    </div>
  );
}

// ─── Properties Panel ────────────────────────────────────

function PropertiesPanel({ seg, onUpdate, onDelete }: { seg: any; onUpdate: (u: any) => void; onDelete: () => void }) {
  return (
    <div className="p-4 space-y-4">
      <div>
        <h3 className="font-semibold text-sm mb-1">📹 {seg.clip?.type === 'video' ? 'Video' : 'Image'} Clip</h3>
        <p className="text-xs text-muted-foreground">{fmt(seg.start_sec)} — {fmt(seg.end_sec)}</p>
      </div>

      {seg.clip?.thumbnail_url && <div className="rounded-lg overflow-hidden border border-border"><img src={seg.clip.thumbnail_url} alt="" className="w-full h-24 object-cover" /></div>}

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Transition</label>
        <select value={seg.transition_in?.type || 'fade'} onChange={e => onUpdate({ transition_in: { type: e.target.value, duration_ms: 300 } })} className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="none">None</option><option value="fade">Fade</option><option value="slide-left">Slide Left</option><option value="zoom">Zoom</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Ken Burns</label>
        <div className="flex gap-2">
          <select value={seg.ken_burns?.enabled ? 'on' : 'off'} onChange={e => onUpdate({ ken_burns: { ...seg.ken_burns, enabled: e.target.value === 'on' } })} className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="off">Off</option><option value="on">On</option>
          </select>
          {seg.ken_burns?.enabled && (
            <select value={seg.ken_burns?.direction || 'center'} onChange={e => onUpdate({ ken_burns: { ...seg.ken_burns, direction: e.target.value } })} className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="center">Center</option><option value="top-left">Top Left</option><option value="top-right">Top Right</option>
            </select>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Mode</label>
        <select value={seg.caption?.mode || 'word-by-word'} onChange={e => onUpdate({ caption: { ...seg.caption, mode: e.target.value } })} className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="word-by-word">Word by Word</option><option value="full-line">Full Line</option><option value="none">None</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Text</label>
        <Textarea value={seg.transcript?.text || ''} onChange={e => onUpdate({ transcript: { ...seg.transcript, text: e.target.value } })} rows={2} className="text-sm" />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium">Caption Color</label>
        <div className="flex gap-2">
          <input type="color" value={seg.caption?.style_override?.caption_color || '#FFFFFF'} onChange={e => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption.style_override, caption_color: e.target.value } } })} className="h-9 w-12 rounded border border-border cursor-pointer" />
          <Input value={seg.caption?.style_override?.caption_color || '#FFFFFF'} onChange={e => onUpdate({ caption: { ...seg.caption, style_override: { ...seg.caption.style_override, caption_color: e.target.value } } })} className="text-xs" />
        </div>
      </div>

      {seg.clip?.search_alternatives?.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium">Alternatives</label>
          <div className="flex gap-1">
            {seg.clip.search_alternatives.map((alt: any, i: number) => (
              <button key={i} onClick={() => onUpdate({ clip: { ...seg.clip, asset_id: alt.asset_id, local_path: alt.local_path, thumbnail_url: alt.thumbnail_url, type: alt.type } })} className="rounded overflow-hidden border border-border hover:border-primary transition-colors">
                <img src={alt.thumbnail_url} alt="" className="w-16 h-10 object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}

      {seg.edit_history?.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium">Edit History ({seg.edit_history.length})</label>
          <div className="text-[10px] text-muted-foreground space-y-0.5">
            {seg.edit_history.slice(-3).map((h: any, i: number) => <div key={i}>{h.tool} — v{h.version}</div>)}
          </div>
        </div>
      )}

      <Button variant="destructive" size="sm" className="w-full" onClick={onDelete}><Trash2 className="h-4 w-4 mr-1" />Delete Segment</Button>
    </div>
  );
}

// ─── AI Panel ────────────────────────────────────────────

function AIPanel({ messages, input, setInput, loading, onSend, chatRef, onClose }: any) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <div className="flex items-center gap-2"><Bot className="h-4 w-4 text-primary" /><span className="text-sm font-medium">AI Copilot</span></div>
        <button onClick={onClose} className="p-1 rounded hover:bg-accent">×</button>
      </div>
      <div ref={chatRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 && (
          <div className="text-sm text-muted-foreground">
            <p className="mb-2">Try:</p>
            <ul className="space-y-1 text-xs">
              <li>• &quot;Replace the clip at 0:05 with a sunset&quot;</li>
              <li>• &quot;Make all captions yellow&quot;</li>
              <li>• &quot;Add fade transitions&quot;</li>
              <li>• &quot;Change text at 0:15 to Subscribe&quot;</li>
            </ul>
          </div>
        )}
        {messages.map((msg: any, i: number) => (
          <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
            <div className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${msg.role === 'user' ? 'bg-primary' : 'bg-secondary'}`}>
              {msg.role === 'user' ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
            </div>
            <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${msg.role === 'user' ? 'bg-primary text-white' : 'bg-secondary'}`}>
              <p className="whitespace-pre-wrap">{msg.content}</p>
            </div>
          </div>
        ))}
        {loading && <div className="flex gap-2"><div className="w-6 h-6 rounded-full bg-secondary flex items-center justify-center"><Bot className="h-3 w-3" /></div><div className="bg-secondary rounded-lg px-3 py-2"><Loader2 className="h-4 w-4 animate-spin" /></div></div>}
      </div>
      <div className="p-3 border-t border-border">
        <div className="flex gap-2">
          <Input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend(); } }} placeholder="Tell me what to change..." disabled={loading} className="text-sm" />
          <Button size="icon" onClick={onSend} disabled={loading || !input.trim()}><Send className="h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
}
