'use client';
import { cn } from '@/lib/utils';
export function Badge({ className, variant = 'default', ...props }: React.HTMLAttributes<HTMLDivElement> & { variant?: 'default' | 'secondary' | 'destructive' | 'outline' }) {
  const s = { default: 'bg-primary text-white', secondary: 'bg-secondary', destructive: 'bg-destructive text-white', outline: 'border border-border' };
  return <div className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', s[variant], className)} {...props} />;
}
