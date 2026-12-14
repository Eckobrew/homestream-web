'use client';

type RankingMetrics = { recall20: number | null; recall50: number | null; ndcg10: number | null;
  uniqueTitles: number | null; rows: number | null; genreCoverage50: number | null; duplicateFraction: number | null;
  replayMs?: number | null; maxReplayMs?: number };
export type RankingEvaluationStatus = {
  profileNames?: Record<string, string>;
  snapshots: number; bytes: number; retentionDays: number;
  report: null | { generatedAt: number; status: string; passed: boolean; reasons: string[];
    opportunities: number; evaluated: number; pending: number; holdoutTitles: number; candidateMisses: number;
    servingParity: boolean; semanticCoverage: number | null;
    recallLift95: null | { lower: number; upper: number; samples: number };
    arms: Record<'baseline' | 'minilm' | 'learned', RankingMetrics>;
    profiles: Array<{ profileId: string; isKids: boolean; opportunities: number; evaluated: number; heldoutTitles: number;
      arms: Record<'baseline' | 'minilm' | 'learned', RankingMetrics> }>;
    runtime: { totalMs: number; rssBeforeMb: number; rssAfterMb: number; learnedScoringMs: number | null };
    limitations: string[] };
};
const percent = (value: number | null | undefined) => value == null ? 'Not measured' : `${(value * 100).toFixed(1)}%`;
const count = (value: number | null | undefined) => value == null ? '—' : value.toFixed(1);
const labels = { baseline: 'Production baseline', minilm: 'Baseline + MiniLM', learned: 'Learned shadow ranker' };

export function RankingEvaluation({ status }: { status?: RankingEvaluationStatus }) {
  const report = status?.report;
  return <section className="rounded-xl border border-white/10 bg-neutral-900/70 p-5 space-y-3" aria-labelledby="ranking-evaluation-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 id="ranking-evaluation-title" className="text-lg font-semibold">End-to-end ranking evaluation</h3>
      {report && <a href="/api/recommender?export=ranking-report" download="homestream-ranking-report.json" className="rounded-lg bg-neutral-800 px-3 py-2 text-sm">Download report</a>}
    </div>
    <p className="text-sm text-neutral-400">Frozen homepage inputs compared with subsequent 2+ minute watches. All configurations use the same candidates. This does not change live recommendations.</p>
    <p>{status?.snapshots ?? 0} saved snapshots · {((status?.bytes ?? 0) / 1048576).toFixed(1)} MiB · {status?.retentionDays ?? 7}-day retention</p>
    {!report ? <p role="status">Collecting ranking snapshots. Each needs a complete 24-hour outcome window; the idle worker refreshes reports hourly.</p> : <>
      <p className="font-semibold text-amber-300">{report.passed ? 'Offline checks passed — controlled live trial still required' : 'Not approved — collecting evidence or a check has failed'}</p>
      <p>{report.evaluated} evaluated / {report.opportunities} mature snapshots · {report.pending} pending · {report.holdoutTitles} distinct held-out profile/title pairs · {report.candidateMisses} watches outside the candidate pool</p>
      <p>Serving replay: {report.servingParity ? 'Exact match' : 'Not verified / mismatch'} · MiniLM coverage: {percent(report.semanticCoverage)}</p>
      {report.reasons.length > 0 && <ul className="list-disc pl-5 text-sm text-neutral-300">{report.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm [&_th]:p-2 [&_td]:p-2"><thead><tr><th>Configuration</th><th>Recall@20</th><th>Recall@50</th><th>NDCG@10</th><th>Unique titles</th><th>Genres@50</th><th>Replay avg / max</th></tr></thead><tbody>
        {(['baseline', 'minilm', 'learned'] as const).map(arm => { const m = report.arms[arm]; return <tr key={arm}><td>{labels[arm]}</td><td>{percent(m.recall20)}</td><td>{percent(m.recall50)}</td><td>{percent(m.ndcg10)}</td><td>{count(m.uniqueTitles)}</td><td>{count(m.genreCoverage50)}</td><td>{count(m.replayMs)} / {count(m.maxReplayMs)} ms</td></tr>; })}
      </tbody></table></div>
      <p className="text-sm">MiniLM Recall@50 lift, paired 95% interval: {report.recallLift95 ? `${percent(report.recallLift95.lower)} to ${percent(report.recallLift95.upper)} (${report.recallLift95.samples} profile-days)` : 'Not enough mature opportunities'}</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm [&_th]:p-2 [&_td]:p-2"><thead><tr><th>Profile</th><th>Held-out titles</th><th>Baseline / MiniLM / learned Recall@50</th></tr></thead><tbody>
        {report.profiles.map(profile => <tr key={profile.profileId}><td>{status?.profileNames?.[profile.profileId] ?? profile.profileId} {profile.isKids ? '(Kids)' : '(Adult)'}</td><td>{profile.heldoutTitles}{profile.heldoutTitles < 5 ? ' · insufficient evidence' : ''}</td><td>{percent(profile.arms.baseline.recall50)} / {percent(profile.arms.minilm.recall50)} / {percent(profile.arms.learned.recall50)}</td></tr>)}
      </tbody></table></div>
      <p className="text-xs text-neutral-400">Report generated {new Date(report.generatedAt).toLocaleString()}. Replay {report.runtime.totalMs.toFixed(1)} ms; process memory {report.runtime.rssBeforeMb.toFixed(1)} → {report.runtime.rssAfterMb.toFixed(1)} MiB. Capture scoring and recording: {count(report.runtime.learnedScoringMs)} ms average. Timings exclude provider retrieval and encoding.</p>
      <details className="text-sm text-neutral-400"><summary>Method and limitations</summary><ul className="list-disc pl-5">{report.limitations.map(text => <li key={text}>{text}</li>)}</ul></details>
    </>}
  </section>;
}
