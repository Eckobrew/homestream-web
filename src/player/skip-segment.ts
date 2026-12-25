export function isTerminalCreditSkip(segment: {type: string; endSeconds: number}, durationSeconds: number): boolean {
  return segment.type === 'credits' && Number.isFinite(durationSeconds) && durationSeconds > 0 && segment.endSeconds >= durationSeconds;
}
