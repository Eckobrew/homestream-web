'use client';
import { useEffect, useState } from 'react';
import type { MediaItem } from '@/types';
import { currentTasteState, loadTasteState, subscribeTaste, updateTaste, saveTasteSetup, type TasteState } from '@/lib/recommendation-client';

export function TastePanel({ candidates }: { candidates: MediaItem[] }) {
  const [state, setState] = useState<TasteState>(), [open, setOpen] = useState(false), [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false), [error, setError] = useState(''), [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => {
    const update = () => setState(currentTasteState());
    const unsubscribe = subscribeTaste(update);
    void loadTasteState().then(update).catch(() => {});
    return unsubscribe;
  }, []);
  const choices = [...new Map(candidates.map(item => [item.id, item])).values()].slice(0, 18);
  if (!state) return null;
  const onboarding = !state.setupDone;
  return <section className="mx-4 md:mx-12 mb-6 rounded-lg bg-neutral-900/95 border border-neutral-800 p-4" aria-label="Recommendation preferences">
    <div className="flex items-center justify-between gap-3">
      <div><h2 className="font-semibold">{onboarding ? 'Make this feel like you' : 'Your recommendations'}</h2>
        {onboarding && <p className="text-sm text-neutral-400 mt-1">Choose a few titles you enjoy. You can skip this and learn as you watch.</p>}</div>
      {!onboarding && <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-sm underline">Tune your taste</button>}
    </div>
    {(onboarding || open) && <div className="mt-4 space-y-4">
      {onboarding && <><div className="flex flex-wrap gap-2">
        {choices.map(item => <button key={item.id} aria-pressed={selected.includes(item.id)} onClick={() => setSelected(current => current.includes(item.id) ? current.filter(id => id !== item.id) : current.length < 12 ? [...current, item.id] : current)}
          className={`rounded-full border px-3 py-2 text-sm ${selected.includes(item.id) ? 'bg-white text-black border-white' : 'border-neutral-600 text-neutral-200'}`}>{item.title}</button>)}
      </div><div className="flex gap-3">
        <button disabled={saving || !selected.length} className="rounded bg-white text-black px-4 py-2 text-sm font-semibold disabled:opacity-40" onClick={async () => {
          setSaving(true); setError('');
          try { await saveTasteSetup(choices.filter(item => selected.includes(item.id))); }
          catch { setError('Could not save your choices. Please try again.'); } finally { setSaving(false); }
        }}>Save my choices</button>
        <button disabled={saving} className="text-sm underline" onClick={() => void updateTaste('setupDone').catch(() => setError('Could not save. Please try again.'))}>Skip for now</button>
      </div></>}
      {state.ratings.length > 0 && <div><p className="text-sm text-neutral-400 mb-2">Your feedback</p><ul className="space-y-2">
        {state.ratings.filter(entry => entry.rating !== 0).map(entry => <li key={entry.key} className="flex items-center justify-between gap-3 text-sm">
          <span>{entry.item.title} <span className="text-neutral-400">· {entry.rating < 0 ? 'Not for me' : entry.rating === 2 ? 'Loved' : 'Liked'}</span></span>
          <button className="underline" onClick={() => void updateTaste('rating', entry.item, 0).catch(() => setError('Could not remove feedback.'))}>Undo</button>
        </li>)}</ul></div>}
      {!onboarding && <div className="border-t border-neutral-700 pt-3">
        <p className="text-sm text-neutral-400 mb-2">Reset your taste profile to start fresh. Your watch history and My List stay available.</p>
        {confirmReset ? <div className="flex gap-4"><button className="text-sm text-red-400 underline" onClick={() => void updateTaste('reset').then(() => { setConfirmReset(false); setSelected([]); }).catch(() => setError('Could not reset. Please try again.'))}>Confirm reset</button><button className="text-sm underline" onClick={() => setConfirmReset(false)}>Cancel</button></div>
          : <button className="text-sm underline" onClick={() => setConfirmReset(true)}>Reset recommendations</button>}
      </div>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>}
  </section>;
}
