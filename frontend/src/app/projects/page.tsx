'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Film, Plus, Clock, CheckCircle, Loader2, AlertCircle } from 'lucide-react';
import { api } from '@/lib/api';

function formatDuration(s: number) { return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`; }

function StatusBadge({ status }: { status: string }) {
  const c: Record<string, any> = {
    pending: { label: 'Pending', variant: 'outline' as const },
    generating: { label: 'Generating', variant: 'secondary' as const, spin: true },
    ready: { label: 'Ready', variant: 'default' as const },
    rendering: { label: 'Rendering', variant: 'secondary' as const, spin: true },
    done: { label: 'Done', variant: 'default' as const },
    error: { label: 'Error', variant: 'destructive' as const },
  };
  const s = c[status] || c.pending;
  return <Badge variant={s.variant} className="gap-1">{s.spin && <Loader2 className="h-3 w-3 animate-spin" />}{s.label}</Badge>;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { api.getProjects().then(setProjects).catch(() => {}).finally(() => setLoading(false)); }, []);

  return (
    <div className="min-h-screen">
      <nav className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary"><Film className="h-4 w-4 text-white" /></div><span className="font-bold">FacelessVideo</span></Link>
          <Button asChild><Link href="/projects/new"><Plus className="h-4 w-4 mr-1" /> New Project</Link></Button>
        </div>
      </nav>

      <div className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-2xl font-bold mb-6">Your Projects</h1>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">{[1, 2].map(i => <Card key={i}><CardContent className="p-6"><Skeleton className="h-5 w-40 mb-3" /><Skeleton className="h-4 w-24" /></CardContent></Card>)}</div>
        ) : projects.length === 0 ? (
          <Card className="border-dashed"><CardContent className="flex flex-col items-center justify-center py-16"><Film className="h-12 w-12 text-muted-foreground mb-4" /><h3 className="text-lg font-semibold mb-2">No projects yet</h3><p className="text-sm text-muted-foreground mb-6">Upload your first audio to create a video</p><Button asChild><Link href="/projects/new"><Plus className="h-4 w-4 mr-1" /> Create First Video</Link></Button></CardContent></Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {projects.map((p: any) => (
              <Link key={p.id} href={p.status === 'ready' || p.status === 'done' ? `/projects/${p.id}` : '#'}>
                <Card className="hover:border-primary/30 transition-colors cursor-pointer">
                  <CardContent className="p-6">
                    <div className="flex items-start justify-between mb-3"><h3 className="font-semibold truncate">{p.name}</h3><StatusBadge status={p.status} /></div>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground"><span>{new Date(p.createdAt).toLocaleDateString()}</span></div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
