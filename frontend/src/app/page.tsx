'use client';

import Link from 'next/link';
import { Mic, Film, Type, Wand2, ArrowRight, Zap, Globe, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <nav className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary"><Film className="h-5 w-5 text-white" /></div>
            <span className="text-lg font-bold">FacelessVideo</span>
          </div>
          <Button asChild><Link href="/projects">Get Started <ArrowRight className="h-4 w-4 ml-1" /></Link></Button>
        </div>
      </nav>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-primary/5 via-transparent to-transparent" />
        <div className="relative mx-auto max-w-4xl px-6 pb-20 pt-24 md:pt-32 text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-4 py-1.5 text-sm text-primary">
            <Zap className="h-4 w-4" /> 100% Free & Open Source — Runs Locally
          </div>
          <h1 className="text-4xl font-bold tracking-tight md:text-6xl">
            Your audio becomes a <span className="text-primary">professional video</span>
          </h1>
          <p className="mt-6 text-lg text-muted-foreground md:text-xl max-w-2xl mx-auto">
            Upload your voiceover. AI auto-adds stock footage, text overlays, transitions, and effects. You control everything via chat or timeline editor. Export 1080p or 4K.
          </p>
          <div className="mt-10 flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
            <Button size="lg" asChild><Link href="/projects/new"><Mic className="h-5 w-5 mr-2" />Upload Audio & Start</Link></Button>
            <Button size="lg" variant="outline" asChild><Link href="/projects">View Projects</Link></Button>
          </div>
        </div>
      </section>

      <section className="py-20 border-t border-border">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="text-2xl font-bold text-center mb-12">How it works</h2>
          <div className="grid gap-8 md:grid-cols-4">
            {[
              { icon: Mic, title: '1. Upload Audio', desc: 'Drop your MP3, WAV, or MP4 file' },
              { icon: Type, title: '2. Auto Transcribe', desc: 'AI transcribes with word-level timestamps' },
              { icon: Film, title: '3. Auto Assemble', desc: 'Stock footage + text overlays added automatically' },
              { icon: Wand2, title: '4. Edit & Export', desc: 'Chat with AI or use timeline. Export 1080p/4K' },
            ].map((s) => (
              <div key={s.title} className="text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10"><s.icon className="h-6 w-6 text-primary" /></div>
                <h3 className="font-semibold">{s.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 border-t border-border">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="text-2xl font-bold text-center mb-12">Everything you need</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { icon: Film, title: 'Auto Stock Footage', desc: 'Pexels videos & images matched to your voice' },
              { icon: Type, title: 'Word-by-Word Captions', desc: 'Karaoke-style text from your speech' },
              { icon: Wand2, title: 'AI Copilot', desc: 'Type commands like "change photo at 0:05 to a city"' },
              { icon: Globe, title: 'Ken Burns Effects', desc: 'Smooth zoom on images, fade/slide transitions' },
              { icon: Lock, title: '100% Local', desc: 'No cloud, no subscriptions. Your Mac, your data.' },
              { icon: Zap, title: 'Instant Edits', desc: 'Pre-fetched alternatives. AI swaps clips in seconds.' },
            ].map((f) => (
              <div key={f.title} className="rounded-xl border border-border p-6 hover:border-primary/30 transition-colors">
                <f.icon className="h-8 w-8 text-primary mb-3" />
                <h3 className="font-semibold">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 border-t border-border">
        <div className="mx-auto max-w-3xl px-6 text-center">
          <h2 className="text-3xl font-bold">Ready to create?</h2>
          <Button size="lg" className="mt-8" asChild><Link href="/projects/new">Start Creating <ArrowRight className="h-4 w-4 ml-2" /></Link></Button>
        </div>
      </section>

      <footer className="border-t border-border py-8">
        <div className="mx-auto max-w-6xl px-6 text-center text-sm text-muted-foreground">FacelessVideo — Open Source · Free Forever</div>
      </footer>
    </div>
  );
}
