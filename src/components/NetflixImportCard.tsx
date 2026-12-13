'use client';

import React, { useState } from 'react';
import { apiFetch } from '@/api/client';
import { Upload, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';

interface NetflixImportResult {
  success: boolean;
  totalRows: number;
  parsedEntries: number;
  matched: number;
  imported: number;
  skippedStale: number;
  dryRun: boolean;
  matches: Array<{
    netflixTitle: string;
    itemId: string;
    matchedTitle: string;
    type: 'movie' | 'episode';
    date: string;
    skippedStale?: boolean;
  }>;
  unmatched: Array<{
    title: string;
    date: string;
    reason: string;
  }>;
}

export function NetflixImportCard() {
  const [fileName, setFileName] = useState<string>('');
  const [csvText, setCsvText] = useState<string>('');
  const [dryRun, setDryRun] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NetflixImportResult | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setError(null);
    setResult(null);
    if (!file) {
      setFileName('');
      setCsvText('');
      return;
    }
    setFileName(file.name);
    try {
      const text = await file.text();
      setCsvText(text);
    } catch {
      setError('Failed to read the selected CSV file.');
    }
  };

  const handleImport = async () => {
    if (!csvText.trim()) {
      setError('Please select a Netflix CSV file first.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await apiFetch('/api/playback/import-netflix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv: csvText, dryRun }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Import failed.');
      } else {
        setResult(data as NetflixImportResult);
      }
    } catch {
      setError('Network error while importing Netflix watch history.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-neutral-900/70 border border-neutral-800 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white">Netflix Watch History Importer</h3>
          <p className="text-xs text-neutral-400 mt-1">
            Upload <code className="text-neutral-300">NetflixViewingHistory.csv</code> or{' '}
            <code className="text-neutral-300">ViewingActivity.csv</code> from your Netflix account export to mark matching movies and episodes as watched.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-sm text-neutral-200 cursor-pointer border border-neutral-700 transition">
          <Upload size={16} />
          <span>{fileName || 'Choose CSV File'}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
            className="rounded border-neutral-700 bg-neutral-800 text-red-600 focus:ring-red-600"
          />
          Dry run (preview matches without saving)
        </label>

        <button
          type="button"
          onClick={handleImport}
          disabled={loading || !csvText.trim()}
          className="ml-auto inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium text-white transition"
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          {loading ? 'Importing...' : dryRun ? 'Preview Import' : 'Import Watch History'}
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg p-3">
          <AlertCircle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-3 bg-neutral-950/60 border border-neutral-800 rounded-lg p-4 text-xs">
          <div className="flex items-center gap-2 text-emerald-400 font-medium">
            <CheckCircle2 size={16} />
            <span>
              {result.dryRun ? 'Dry run complete' : 'Import complete'}: {result.matched} matched out of {result.parsedEntries} entries
              {!result.dryRun && ` (${result.imported} imported, ${result.skippedStale} skipped as older)`}
            </span>
          </div>

          {result.unmatched.length > 0 && (
            <details className="text-neutral-400">
              <summary className="cursor-pointer hover:text-neutral-200">
                {result.unmatched.length} unmatched {result.unmatched.length === 1 ? 'title' : 'titles'}
              </summary>
              <ul className="mt-2 max-h-40 overflow-y-auto space-y-1 pl-4 list-disc">
                {result.unmatched.slice(0, 100).map((item, idx) => (
                  <li key={`${item.title}-${idx}`}>
                    <span className="text-neutral-300">{item.title}</span>
                    {item.date ? ` (${item.date})` : ''}
                  </li>
                ))}
                {result.unmatched.length > 100 && (
                  <li className="text-neutral-500">...and {result.unmatched.length - 100} more</li>
                )}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
