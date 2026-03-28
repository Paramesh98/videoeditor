'use client';
import { cn } from '@/lib/utils';
export function Separator({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn('h-[1px] w-full bg-border', className)} {...props} />; }
