'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  asChild?: boolean;
}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', asChild, children, ...props }, ref) => {
    const Comp = asChild ? 'span' : 'button';
    const v = { default: 'bg-primary text-white hover:bg-primary/90', destructive: 'bg-destructive text-white', outline: 'border border-input hover:bg-accent', secondary: 'bg-secondary hover:bg-secondary/80', ghost: 'hover:bg-accent' };
    const s = { default: 'h-10 px-4 py-2', sm: 'h-9 px-3 text-sm', lg: 'h-11 px-8', icon: 'h-10 w-10' };
    return <Comp ref={ref} className={cn('inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50', v[variant], s[size], className)} {...props}>{children}</Comp>;
  }
);
Button.displayName = 'Button';
