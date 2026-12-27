import React, { useState } from 'react';
import { Camera, Check, Lock, MessageSquarePlus, ThumbsDown, ThumbsUp, Unlock } from 'lucide-react';
import type { ApprovalCard, AssetSpec, ProjectDirection } from '@modelscaper/schema';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Separator
} from '@/components/ui';

interface ApprovalCanvasPanelProps {
  spec: AssetSpec;
  cards: ApprovalCard[];
  direction: ProjectDirection;
  onCaptureCard: () => void;
  onUpdateCard: (id: string, patch: Partial<ApprovalCard>) => void;
  onUpdateDirection: (next: ProjectDirection) => void;
}

const QUICK_REASONS = ['Too realistic', 'Wrong proportions', 'Too dark', 'Wrong colours', 'Too much detail'];

export const ApprovalCanvasPanel: React.FC<ApprovalCanvasPanelProps> = ({
  spec,
  cards,
  direction,
  onCaptureCard,
  onUpdateCard,
  onUpdateDirection
}) => {
  const [noteInput, setNoteInput] = useState('');

  const handleImageClick = (card: ApprovalCard, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Number(((e.clientX - rect.left) / rect.width).toFixed(3));
    const y = Number(((e.clientY - rect.top) / rect.height).toFixed(3));
    const noteText = noteInput.trim() || 'Marked spot for refinement';
    onUpdateCard(card.id, {
      annotations: [
        ...card.annotations,
        { id: `ann-${Date.now()}`, x, y, note: noteText, createdAt: new Date().toISOString() }
      ]
    });
    setNoteInput('');
  };

  return (
    <div className="flex flex-col gap-2">
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="truncate">Project Direction (v{direction.version})</span>
            <Button
              variant={direction.lockedLook ? 'active' : 'outline'}
              size="xs"
              className="shrink-0"
              onClick={() =>
                onUpdateDirection({
                  ...direction,
                  version: direction.version + 1,
                  lockedLook: direction.lockedLook ? null : spec.style.look,
                  lockedProportions: direction.lockedProportions ? null : spec.style.proportions,
                  lockedTheme: direction.lockedTheme ? null : spec.dungeonTheme,
                  updatedAt: new Date().toISOString()
                })
              }
            >
              {direction.lockedLook ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
              {direction.lockedLook ? 'Unlock' : 'Lock Current Style'}
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-1">
            <Badge variant="info">Look: {direction.lockedLook ?? 'Unlocked'}</Badge>
            <Badge variant="purple">Proportions: {direction.lockedProportions ?? 'Unlocked'}</Badge>
            <Badge variant="warning">Theme: {direction.lockedTheme ?? 'Unlocked'}</Badge>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <span>Approval Board ({cards.length})</span>
            <Button variant="default" size="xs" className="shrink-0" onClick={onCaptureCard}>
              <Camera className="h-3 w-3" /> Pin Snapshot
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-1">
            <Label htmlFor="approval-note-input">Click any snapshot below to drop a pinned note</Label>
            <Input
              id="approval-note-input"
              placeholder="Note text before clicking (e.g. Wider shoulders)"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {cards.length === 0 ? (
        <Card>
          <CardContent className="pt-2.5">
            <p className="text-[11.5px] leading-snug text-muted-foreground">
              Click <strong className="font-semibold text-foreground">Pin Snapshot</strong> to add the current 3D view
              to your Approval Canvas. Approve or reject cards, add quick reasons, and click directly on the preview to
              drop persistent spot notes.
            </p>
          </CardContent>
        </Card>
      ) : (
        cards.map((card) => (
          <Card key={card.id}>
            <CardHeader>
              <CardTitle className="normal-case tracking-normal text-xs font-semibold text-foreground">
                <span className="truncate">{card.title}</span>
                <Badge
                  variant={
                    card.status === 'approved' ? 'success' : card.status === 'rejected' ? 'warning' : 'info'
                  }
                  className="shrink-0 capitalize"
                >
                  {card.status}
                </Badge>
              </CardTitle>
            </CardHeader>

            <CardContent>
              {card.thumbnailDataUrl && (
                <div
                  onClick={(e) => handleImageClick(card, e)}
                  className="relative cursor-crosshair overflow-hidden rounded-md border border-border bg-zinc-950"
                  title="Click anywhere on image to drop a marked annotation pin"
                >
                  <img src={card.thumbnailDataUrl} alt={card.title} className="block w-full" />
                  {card.annotations.map((ann, idx) => (
                    <div
                      key={ann.id}
                      title={ann.note}
                      className="grid h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-amber-500 text-[10px] font-extrabold text-zinc-950 shadow-xs"
                      style={{
                        position: 'absolute',
                        left: `${ann.x * 100}%`,
                        top: `${ann.y * 100}%`
                      }}
                    >
                      {idx + 1}
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[11px] leading-snug text-muted-foreground">{card.summary}</p>

              {card.annotations.length > 0 && (
                <div className="flex flex-col gap-1 rounded-md border border-amber-500/25 bg-amber-500/8 px-2 py-1.5">
                  {card.annotations.map((ann, i) => (
                    <div key={ann.id} className="flex items-start gap-1.5 text-[11px] leading-snug text-amber-300">
                      <MessageSquarePlus className="mt-0.5 h-3 w-3 shrink-0" />
                      <span className="break-words">
                        #{i + 1}: {ann.note}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1">
                <Button
                  variant={card.status === 'approved' ? 'success' : 'outline'}
                  size="xs"
                  className="w-full min-w-0 px-1.5"
                  onClick={() => onUpdateCard(card.id, { status: 'approved' })}
                >
                  <ThumbsUp className="h-3 w-3 shrink-0" />
                  <span className="truncate">Approve</span>
                </Button>
                <Button
                  variant={card.status === 'rejected' ? 'destructive' : 'outline'}
                  size="xs"
                  className="w-full min-w-0 px-1.5"
                  onClick={() => onUpdateCard(card.id, { status: 'rejected' })}
                >
                  <ThumbsDown className="h-3 w-3 shrink-0" />
                  <span className="truncate">Reject</span>
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  className="w-full min-w-0 px-1.5"
                  onClick={() => {
                    onUpdateDirection({
                      ...direction,
                      version: direction.version + 1,
                      lockedLook: card.style ?? direction.lockedLook,
                      lockedTheme: card.theme ?? direction.lockedTheme,
                      rules: [...direction.rules, `Follow approved card: ${card.title}`],
                      updatedAt: new Date().toISOString()
                    });
                  }}
                >
                  <Check className="h-3 w-3 shrink-0" />
                  <span className="truncate">Make Rule</span>
                </Button>
              </div>

              <Separator />

              <div className="flex flex-wrap gap-1">
                {QUICK_REASONS.map((r) => {
                  const active = card.reasons.includes(r);
                  return (
                    <Button
                      key={r}
                      variant={active ? 'active' : 'outline'}
                      size="xs"
                      className="h-5 px-1.5 text-[10px]"
                      onClick={() =>
                        onUpdateCard(card.id, {
                          reasons: active ? card.reasons.filter((x) => x !== r) : [...card.reasons, r]
                        })
                      }
                    >
                      {r}
                    </Button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
};
