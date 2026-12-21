/** Reapply the chosen external captions when the browser reloads media or replaces tracks. */
export function bindSubtitleSelection(video: HTMLVideoElement, selectedId: string | null): () => void {
  const elements = Array.from(video.querySelectorAll<HTMLTrackElement>('track[data-subtitle-id]'));
  const apply = () => {
    const selected = elements.find(element => element.dataset.subtitleId === selectedId)?.track;
    for (const track of Array.from(video.textTracks)) {
      if (track.kind !== 'subtitles' && track.kind !== 'captions') continue;
      // Hidden tracks still fetch and emit cuechange for HomeStream's caption overlay.
      const mode = track === selected ? 'hidden' : 'disabled';
      if (track.mode !== mode) track.mode = mode;
    }
  };
  for (const element of elements) element.addEventListener('load', apply);
  for (const event of ['loadedmetadata', 'loadeddata', 'canplay', 'emptied']) video.addEventListener(event, apply);
  video.textTracks.addEventListener('addtrack', apply);
  video.textTracks.addEventListener('change', apply);
  apply();
  return () => {
    for (const element of elements) element.removeEventListener('load', apply);
    for (const event of ['loadedmetadata', 'loadeddata', 'canplay', 'emptied']) video.removeEventListener(event, apply);
    video.textTracks.removeEventListener('addtrack', apply);
    video.textTracks.removeEventListener('change', apply);
  };
}
