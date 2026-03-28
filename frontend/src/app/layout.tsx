import type { Metadata } from 'next';
import './global.css';
import { Toaster } from '@/components/ui/sonner';

export const metadata: Metadata = {
  title: 'FacelessVideo — Create Videos from Audio',
  description: 'Turn audio into professional faceless videos with auto stock footage, text overlays, and AI editing.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background text-foreground antialiased">
        {children}
        <Toaster theme="dark" position="bottom-right" richColors />
      </body>
    </html>
  );
}
