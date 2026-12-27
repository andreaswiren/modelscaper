import React, { useState } from 'react';
import { Camera, Check, Lock, MessageSquarePlus, ThumbsDown, ThumbsUp, Unlock } from 'lucide-react';
import type { ApprovalCard, AssetSpec, ProjectDirection } from '@modelscaper/schema';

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="ms-section">
        <div className="ms-section-title">
          <span>Project Direction (v{direction.version})</span>
          <button
            className="ms-btn ms-btn-sm"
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
            {direction.lockedLook ? <Unlock size={12} /> : <Lock size={12} />}
            {direction.lockedLook ? 'Unlock' : 'Lock Current Style'}
          </button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, fontSize: 11 }}>
          <span className="ms-badge cyan">Look: {direction.lockedLook ?? 'Unlocked'}</span>
          <span className="ms-badge purple">Proportions: {direction.lockedProportions ?? 'Unlocked'}</span>
          <span className="ms-badge amber">Theme: {direction.lockedTheme ?? 'Unlocked'}</span>
        </div>
      </div>

      <div className="ms-section">
        <div className="ms-section-title">
          <span>Approval Board ({cards.length})</span>
          <button className="ms-btn ms-btn-sm primary" onClick={onCaptureCard}>
            <Camera size={12} /> Pin Snapshot
          </button>
        </div>
        <div className="ms-field">
          <label>Click any snapshot below to drop a pinned note:</label>
          <input
            className="ms-input"
            placeholder="Note text before clicking image (e.g. Wider shoulders)"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
          />
        </div>
      </div>

      {cards.length === 0 ? (
        <div className="ms-section" style={{ color: '#94a3b8', fontSize: 12 }}>
          Click <b>Pin Snapshot</b> to add the current 3D view to your Approval Canvas. Approve or reject cards, add quick
          reasons, and click directly on the preview to drop persistent spot notes.
        </div>
      ) : (
        cards.map((card) => (
          <div key={card.id} className="ms-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, fontSize: 12 }}>{card.title}</span>
              <span
                className={`ms-badge ${
                  card.status === 'approved' ? 'green' : card.status === 'rejected' ? 'amber' : 'cyan'
                }`}
              >
                {card.status}
              </span>
            </div>

            {card.thumbnailDataUrl && (
              <div
                onClick={(e) => handleImageClick(card, e)}
                style={{ position: 'relative', cursor: 'crosshair', borderRadius: 7, overflow: 'hidden', border: '1px solid #22304f' }}
                title="Click anywhere on image to drop a marked annotation pin"
              >
                <img src={card.thumbnailDataUrl} alt={card.title} style={{ width: '100%', display: 'block' }} />
                {card.annotations.map((ann, idx) => (
                  <div
                    key={ann.id}
                    title={ann.note}
                    style={{
                      position: 'absolute',
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      transform: 'translate(-50%, -50%)',
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      background: '#f59e0b',
                      color: '#09090b',
                      fontWeight: 800,
                      fontSize: 10,
                      display: 'grid',
                      placeItems: 'center',
                      border: '2px solid #fff'
                    }}
                  >
                    {idx + 1}
                  </div>
                ))}
              </div>
            )}

            <div style={{ fontSize: 11, color: '#94a3b8' }}>{card.summary}</div>

            {card.annotations.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {card.annotations.map((ann, i) => (
                  <div key={ann.id} style={{ fontSize: 11, color: '#fcd34d', display: 'flex', gap: 5 }}>
                    <MessageSquarePlus size={12} /> #{i + 1}: {ann.note}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 5 }}>
              <button
                className={`ms-btn ms-btn-sm ${card.status === 'approved' ? 'success' : ''}`}
                onClick={() => onUpdateCard(card.id, { status: 'approved' })}
              >
                <ThumbsUp size={12} /> Approve
              </button>
              <button
                className={`ms-btn ms-btn-sm ${card.status === 'rejected' ? 'danger' : ''}`}
                onClick={() => onUpdateCard(card.id, { status: 'rejected' })}
              >
                <ThumbsDown size={12} /> Reject
              </button>
              <button
                className="ms-btn ms-btn-sm"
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
                <Check size={12} /> Make Rule
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {QUICK_REASONS.map((r) => {
                const active = card.reasons.includes(r);
                return (
                  <button
                    key={r}
                    className={`ms-btn ms-btn-sm ${active ? 'active' : ''}`}
                    style={{ fontSize: 10, padding: '2px 6px' }}
                    onClick={() =>
                      onUpdateCard(card.id, {
                        reasons: active ? card.reasons.filter((x) => x !== r) : [...card.reasons, r]
                      })
                    }
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
};
