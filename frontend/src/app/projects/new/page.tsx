'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';
import { Film, Upload, Mic, Loader2, ArrowLeft, FileAudio, X } from 'lucide-react';
import { api } from '@/lib/api';

export default function NewProjectPage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<'form' | 'uploading' | 'generating'>('form');
  const [status, setStatus] = useState('');

  const handleSubmit = async () => {
    if (!file) { toast.error('Select an audio file'); return; }
    try {
      setStep('uploading');
      setStatus('Creating project...');

      const project = await api.createProject(name || file.name.replace(/\.[^/.]+$/, ''));

      setStatus('Uploading audio...');
      await api.uploadAudio(project.id, file);

      setStep('generating');
      setStatus('Transcribing & building timeline...');

      // Listen to SSE for progress
      const es = api.sse(project.id);
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          setStatus(data.message || 'Processing...');
          if (data.step === 'done') {
            es.close();
            toast.success('Ready!');
            router.push(`/projects/${project.id}`);
          }
          if (data.step === 'error') {
            es.close();
            toast.error(data.message);
            setStep('form');
          }
        } catch {}
      };

      await api.generate(project.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
      setStep('form');
    }
  };

  if (step !== 'form') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center">
        <div className="relative mb-8">
          <div className="h-16 w-16 rounded-full border-4 border-primary/20 animate-pulse" />
          <Loader2 className="absolute inset-0 m-auto h-8 w-8 animate-spin text-primary" />
        </div>
        <h2 className="text-xl font-semibold mb-2">{step === 'uploading' ? 'Uploading...' : 'Generating Your Video'}</h2>
        <p className="text-muted-foreground text-center max-w-md">{status}</p>
        <p className="text-xs text-muted-foreground mt-4">This may take a few minutes — do not close this page</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <nav className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center px-6 py-4">
          <Button variant="ghost" size="sm" asChild className="mr-4"><Link href="/projects"><ArrowLeft className="h-4 w-4 mr-1" />Back</Link></Button>
          <div className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary"><Film className="h-4 w-4 text-white" /></div><span className="font-bold">New Project</span></div>
        </div>
      </nav>

      <div className="mx-auto max-w-3xl px-6 py-10 animate-fade-in">
        <h1 className="text-2xl font-bold">Create a new video</h1>
        <p className="text-muted-foreground mt-1">Upload your audio and AI will do the rest</p>

        <Card className="mt-8">
          <CardContent className="p-6 space-y-6">
            <div className="space-y-2">
              <label className="text-sm font-medium">Project Name</label>
              <Input placeholder="My awesome video" value={name} onChange={e => setName(e.target.value)} />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Audio File</label>
              <div onClick={() => fileRef.current?.click()} className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 cursor-pointer transition-colors ${file ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`}>
                <input ref={fileRef} type="file" accept=".mp3,.wav,.mp4,.m4a" onChange={e => setFile(e.target.files?.[0] || null)} className="hidden" />
                {file ? (
                  <div className="flex items-center gap-3">
                    <FileAudio className="h-8 w-8 text-primary" />
                    <div><p className="font-medium">{file.name}</p><p className="text-sm text-muted-foreground">{(file.size / 1024 / 1024).toFixed(1)} MB</p></div>
                    <button onClick={e => { e.stopPropagation(); setFile(null); }} className="ml-2 p-1 rounded hover:bg-accent"><X className="h-4 w-4" /></button>
                  </div>
                ) : (
                  <><Upload className="h-10 w-10 text-muted-foreground mb-3" /><p className="font-medium">Drop your audio here</p><p className="text-sm text-muted-foreground mt-1">MP3, WAV, or MP4 up to 500MB</p></>
                )}
              </div>
            </div>

            <Button className="w-full" size="lg" onClick={handleSubmit} disabled={!file}>
              <Mic className="h-5 w-5 mr-2" />Create Video
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
