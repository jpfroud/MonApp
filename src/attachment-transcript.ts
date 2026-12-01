export interface TranscriptCue { startMs: number; endMs: number; text: string }
export interface AttachmentTranscript { language: 'fr'; cues: TranscriptCue[] }
export interface PublishedTranscript extends AttachmentTranscript { version: string }

export interface TranscriptAccess {
  read: (signal: AbortSignal) => Promise<PublishedTranscript | null>;
  save?: (expectedVersion: string | null, cues: TranscriptCue[], signal: AbortSignal) => Promise<PublishedTranscript>;
  remove?: (expectedVersion: string, signal: AbortSignal) => Promise<void>;
}

function clockPart(value: number, digits = 2) { return String(value).padStart(digits, '0'); }

export function cueTime(ms: number) {
  return `${clockPart(Math.floor(ms / 60_000))}:${clockPart(Math.floor(ms / 1000) % 60)}`;
}

function vttTime(ms: number) {
  return `${clockPart(Math.floor(ms / 3_600_000))}:${clockPart(Math.floor(ms / 60_000) % 60)}:${clockPart(Math.floor(ms / 1000) % 60)}.${clockPart(ms % 1000, 3)}`;
}

export function transcriptVtt({ cues }: AttachmentTranscript) {
  return `WEBVTT\n\n${cues.map(({ startMs, endMs, text }) => {
    const plain = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/gu, ' ')
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `${vttTime(startMs)} --> ${vttTime(endMs)}\n${plain}\n\n`;
  }).join('')}`;
}
