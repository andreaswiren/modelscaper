export interface VisemeFrame {
  timeSec: number;
  viseme: 'sil' | 'PP' | 'FF' | 'TH' | 'DD' | 'kk' | 'CH' | 'SS' | 'nn' | 'RR' | 'aa' | 'E' | 'I' | 'O' | 'U';
  jawOpen: number;
  mouthWidth: number;
  word?: string;
}

export interface LipSyncTrack {
  language: 'en' | 'sv';
  text: string;
  durationSec: number;
  frames: VisemeFrame[];
  source: 'browser_audio_fft' | 'phoneme_heuristic' | 'elevenlabs';
}

const CHAR_TO_VISEME: Record<string, { viseme: VisemeFrame['viseme']; jaw: number; width: number }> = {
  p: { viseme: 'PP', jaw: 0.0, width: 0.85 },
  b: { viseme: 'PP', jaw: 0.0, width: 0.85 },
  m: { viseme: 'PP', jaw: 0.0, width: 0.82 },
  f: { viseme: 'FF', jaw: 0.15, width: 1.05 },
  v: { viseme: 'FF', jaw: 0.15, width: 1.05 },
  a: { viseme: 'aa', jaw: 0.92, width: 1.1 },
  å: { viseme: 'O', jaw: 0.72, width: 0.75 },
  ä: { viseme: 'E', jaw: 0.65, width: 1.25 },
  ö: { viseme: 'O', jaw: 0.62, width: 0.8 },
  e: { viseme: 'E', jaw: 0.52, width: 1.28 },
  i: { viseme: 'I', jaw: 0.35, width: 1.38 },
  o: { viseme: 'O', jaw: 0.75, width: 0.72 },
  u: { viseme: 'U', jaw: 0.45, width: 0.62 },
  y: { viseme: 'U', jaw: 0.4, width: 0.75 },
  s: { viseme: 'SS', jaw: 0.18, width: 1.18 },
  t: { viseme: 'DD', jaw: 0.25, width: 1.0 },
  d: { viseme: 'DD', jaw: 0.25, width: 1.0 },
  k: { viseme: 'kk', jaw: 0.38, width: 0.95 },
  g: { viseme: 'kk', jaw: 0.38, width: 0.95 },
  r: { viseme: 'RR', jaw: 0.32, width: 0.92 },
  n: { viseme: 'nn', jaw: 0.25, width: 1.0 },
  l: { viseme: 'nn', jaw: 0.3, width: 1.0 }
};

/**
 * Generates co-articulated ARKit-compatible viseme frames from Swedish or English text.
 * Guarantees full lip closure (jawOpen = 0) on p, b, and m.
 */
export function generateLipSyncFromText(text: string, language: 'en' | 'sv' = 'en', pace = 1.0): LipSyncTrack {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const frames: VisemeFrame[] = [{ timeSec: 0, viseme: 'sil', jawOpen: 0, mouthWidth: 1 }];
  let cursor = 0.08;
  const charDur = 0.075 / Math.max(0.4, Math.min(2.0, pace));

  for (const word of words) {
    const lower = word.toLowerCase();
    for (let i = 0; i < lower.length; i++) {
      const ch = lower[i];
      const mapped = CHAR_TO_VISEME[ch];
      if (mapped) {
        frames.push({
          timeSec: Number(cursor.toFixed(3)),
          viseme: mapped.viseme,
          jawOpen: mapped.jaw,
          mouthWidth: mapped.width,
          word: i === 0 ? word : undefined
        });
        cursor += charDur;
      }
    }
    frames.push({ timeSec: Number(cursor.toFixed(3)), viseme: 'sil', jawOpen: 0.04, mouthWidth: 1 });
    cursor += 0.09 / pace;
  }

  frames.push({ timeSec: Number((cursor + 0.1).toFixed(3)), viseme: 'sil', jawOpen: 0, mouthWidth: 1 });
  return {
    language,
    text,
    durationSec: Number((cursor + 0.15).toFixed(2)),
    frames,
    source: 'phoneme_heuristic'
  };
}

/**
 * Solves lip sync directly in the browser from an uploaded AudioBuffer using RMS amplitude
 * and zero-crossing rate heuristics mapped to viseme/ARKit jaw & width curves.
 */
export function solveLipSyncFromAudioBuffer(buffer: AudioBuffer, label = 'Uploaded Audio'): LipSyncTrack {
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const hopSec = 0.05;
  const hopSamples = Math.max(1, Math.floor(sampleRate * hopSec));
  const frames: VisemeFrame[] = [];

  for (let offset = 0; offset < data.length; offset += hopSamples) {
    const end = Math.min(data.length, offset + hopSamples);
    let sumSq = 0;
    let zeroCrossings = 0;
    for (let i = offset + 1; i < end; i++) {
      sumSq += data[i] * data[i];
      if ((data[i - 1] >= 0 && data[i] < 0) || (data[i - 1] < 0 && data[i] >= 0)) {
        zeroCrossings++;
      }
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - offset));
    const zcr = zeroCrossings / Math.max(1, end - offset);
    const timeSec = Number((offset / sampleRate).toFixed(3));

    if (rms < 0.018) {
      frames.push({ timeSec, viseme: 'sil', jawOpen: 0, mouthWidth: 1 });
    } else if (zcr > 0.16) {
      frames.push({ timeSec, viseme: 'SS', jawOpen: Math.min(0.4, rms * 2.2), mouthWidth: 1.25 });
    } else if (rms > 0.12) {
      frames.push({ timeSec, viseme: 'aa', jawOpen: Math.min(1, rms * 3.8), mouthWidth: 1.08 });
    } else {
      frames.push({ timeSec, viseme: 'O', jawOpen: Math.min(0.75, rms * 3.2), mouthWidth: 0.78 });
    }
  }

  return {
    language: 'en',
    text: label,
    durationSec: Number(buffer.duration.toFixed(2)),
    frames,
    source: 'browser_audio_fft'
  };
}

export function sampleLipSyncAt(track: LipSyncTrack, timeSec: number): { jawOpen: number; mouthWidth: number; viseme: string } {
  if (!track.frames.length) return { jawOpen: 0, mouthWidth: 1, viseme: 'sil' };
  if (timeSec <= track.frames[0].timeSec) {
    return { jawOpen: track.frames[0].jawOpen, mouthWidth: track.frames[0].mouthWidth, viseme: track.frames[0].viseme };
  }
  for (let i = 0; i < track.frames.length - 1; i++) {
    const a = track.frames[i];
    const b = track.frames[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = Math.max(0.001, b.timeSec - a.timeSec);
      const t = (timeSec - a.timeSec) / span;
      // Preserve crisp closure on bilabials (PP)
      const jaw = a.viseme === 'PP' && t < 0.5 ? 0 : a.jawOpen + (b.jawOpen - a.jawOpen) * t;
      const width = a.mouthWidth + (b.mouthWidth - a.mouthWidth) * t;
      return { jawOpen: jaw, mouthWidth: width, viseme: t < 0.5 ? a.viseme : b.viseme };
    }
  }
  const last = track.frames[track.frames.length - 1];
  return { jawOpen: last.jawOpen, mouthWidth: last.mouthWidth, viseme: last.viseme };
}
