import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search, X } from 'lucide-react';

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
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter((it) => `${it.label} ${it.category} ${it.keywords ?? ''}`.toLowerCase().includes(q))
      .slice(0, 20);
  }, [items, query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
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
    <div className="ms-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Studio Command Palette">
      <div
        className="ms-cmd-modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="ms-cmd-search">
          <Search size={15} color="#38bdf8" />
          <input
            ref={inputRef}
            className="ms-cmd-input"
            placeholder="Jump to any asset, gear loadout, style, clip, Stride Course, Multi-View, or provider..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
          />
          <button className="ms-btn ms-btn-sm" onClick={onClose} aria-label="Close Command Palette">
            <X size={13} />
          </button>
        </div>

        <div className="ms-cmd-list">
          {filtered.length === 0 ? (
            <div style={{ padding: 16, textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>
              No matching studio commands.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                className={`ms-cmd-item ${idx === selectedIdx ? 'selected' : ''}`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Command size={12} color="#38bdf8" />
                  <span>{item.label}</span>
                </span>
                <span className="ms-badge">{item.category}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
