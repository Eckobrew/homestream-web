export interface SubtitleCue { start: number; end: number; text: string; }

/** Read WebVTT without depending on the browser's native HLS text-track renderer. */
export function parseSubtitleCues(vtt: string): SubtitleCue[] {
  const seconds = (value: string) => value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return vtt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).flatMap(block => {
    const lines = block.split('\n');
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) return [];
    const index = lines.findIndex(line => /-->/.test(line));
    const timing = lines[index]?.match(/^\s*((?:\d+:)?\d{2}:\d{2}\.\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}\.\d{3})(?:\s|$)/);
    if (!timing) return [];
    const start = seconds(timing[1]), end = seconds(timing[2]);
    const text = lines.slice(index + 1).join('\n').replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (original, entity: string) => {
      if (!entity.startsWith('#')) return entities[entity.toLowerCase()] || original;
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
    }).trim();
    return Number.isFinite(start) && end > start && text ? [{ start, end, text }] : [];
  });
}

export function subtitleLinesAt(cues: SubtitleCue[], seconds: number): string[] {
  return cues.filter(cue => cue.start <= seconds && seconds < cue.end).map(cue => cue.text);
}
