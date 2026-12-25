/** Keep file-provider labels out of the subtitle selector while retaining useful variants. */
export function subtitleOptionLabel(track: { title: string; language?: string; isForced?: boolean }): string {
  const aliases: Record<string, string> = { eng: 'en', ita: 'it', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', por: 'pt' };
  const language = aliases[track.language?.toLowerCase() || ''] || track.language;
  let display = '';
  try { if (language && !['und','unknown','zxx'].includes(language)) display = new Intl.DisplayNames(['en'], { type: 'language' }).of(language) || ''; } catch { /* Preserve a custom label. */ }
  const title = track.title.trim();
  const generic = !title || /^sub\s+[a-z]{2,3}(?:\s+(?:full|forced))?$/i.test(title) || /^[a-z]{2,3}(?:\s*\((?:sidecar|external)\))?$/i.test(title);
  const name = generic ? display || title || 'Subtitles' : title;
  const details = [];
  if (track.isForced || /\bforced\b/i.test(title)) details.push('Forced');
  if (/\b(?:sidecar|external)\b/i.test(title)) details.push('External');
  return name + (details.length && generic ? ` (${details.join(', ')})` : '');
}
