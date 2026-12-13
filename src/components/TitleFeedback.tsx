'use client';
import { useEffect, useState } from 'react';
import { Heart, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { MediaItem } from '@/types';
import { currentTasteState, learningItemKey, loadTasteState, subscribeTaste, updateTaste } from '@/lib/recommendation-client';

export function TitleFeedback({ item }: { item: MediaItem }) {
  const [rating, setRating] = useState(0), [saving, setSaving] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    const update = () => setRating(currentTasteState()?.ratings.find(entry => entry.key === learningItemKey(item))?.rating || 0);
    update(); const unsubscribe = subscribeTaste(update);
    void loadTasteState().catch(() => {});
    return unsubscribe;
  }, [item.id, item.tmdbId, item.type]);
  return <div className="flex items-center gap-1" onClick={event => event.stopPropagation()}>
    {[{ value: -1, label: 'Not for me', Icon: ThumbsDown }, { value: 1, label: 'I like this', Icon: ThumbsUp }, { value: 2, label: 'I love this', Icon: Heart }].map(({ value, label, Icon }) =>
      <button key={value} type="button" aria-label={label} title={error || label} aria-pressed={rating === value} disabled={saving}
        className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors disabled:opacity-50 ${rating === value ? 'border-white text-white bg-white/20' : 'border-neutral-500 text-neutral-300 hover:border-white hover:text-white'}`}
        onClick={async () => {
          setSaving(true); setError('');
          try { await updateTaste('rating', item, rating === value ? 0 : value); }
          catch { setError('Could not save. Please try again.'); }
          finally { setSaving(false); }
        }}><Icon size={14} fill={rating === value ? 'currentColor' : 'none'} /></button>)}
    {error && <span role="alert" className="sr-only">{error}</span>}
  </div>;
}
