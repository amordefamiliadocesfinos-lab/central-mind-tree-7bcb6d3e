import { useEffect, useState, type ComponentProps } from 'react';
import { DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

// Mobile keyboards can resize the visual viewport without changing 100dvh.
export function FinancialDialogContent({ className, style, ...props }: ComponentProps<typeof DialogContent>) {
  const [bounds, setBounds] = useState<{top: number; maxHeight: number}>();
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setBounds({
      top: viewport.offsetTop + viewport.height / 2,
      maxHeight: Math.max(0, viewport.height - 24),
    });
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return <DialogContent {...props} style={{...bounds, ...style}}
    className={cn('w-[calc(100%-1rem)] grid-cols-1 max-h-[92dvh] overflow-auto overscroll-contain p-4 sm:p-6 [overflow-wrap:anywhere] [&_h2]:pr-6 [&_input]:min-w-0 [&_input]:max-w-full [&_input]:scroll-my-4 [&_button]:whitespace-normal [&_button]:h-auto [&_button]:min-h-10', className)}/>;
}
