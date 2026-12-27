import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search } from 'lucide-react';
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle
} from '@/components/ui';
import { cn } from '@/lib/utils';

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, items }) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter((it) => `${it.label} ${it.category} ${it.keywords ?? ''}`.toLowerCase().includes(q))
      .slice(0, 20);
  }, [items, query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filtered[selectedIdx]) {
      e.preventDefault();
      filtered[selectedIdx].run();
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        aria-label="Studio Command Palette"
        onKeyDown={handleKeyDown}
        className="max-w-lg w-[min(512px,94vw)] gap-0 p-0 overflow-hidden bg-card border-border"
      >
        <DialogTitle className="sr-only">Studio Command Palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search and execute studio commands, assets, styles, clips, and providers.
        </DialogDescription>

        <div className="flex items-center gap-2 border-b border-border/80 px-3 py-2.5 pr-12">
          <Search className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <input
            ref={inputRef}
            type="text"
            className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            placeholder="Jump to any asset, gear loadout, style, clip, Stride Course, Multi-View, or provider..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
          />
        </div>

        <div className="flex max-h-[340px] flex-col gap-0.5 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No matching studio commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                    selected
                      ? 'bg-accent text-accent-foreground'
                      : 'text-foreground/90 hover:bg-accent/60'
                  )}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Command
                      className={cn(
                        'h-3 w-3 shrink-0',
                        selected ? 'text-sky-400' : 'text-muted-foreground'
                      )}
                    />
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  <Badge variant={selected ? 'info' : 'secondary'} className="shrink-0">
                    {item.category}
                  </Badge>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border/70 bg-muted/40 px-3 py-1.5 text-[10px] text-muted-foreground">
          <span>↑↓ navigate &middot; ↵ select &middot; esc close</span>
          <span>
            {filtered.length} {filtered.length === 1 ? 'command' : 'commands'}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};
