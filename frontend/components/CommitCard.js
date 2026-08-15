'use client';

import { motion } from 'framer-motion';

const STATUS_STYLES = {
  analyzed: 'bg-emerald-500/10 text-emerald-400',
  analyzing: 'bg-amber-500/10 text-amber-400',
  pending: 'bg-zinc-500/10 text-zinc-400',
  failed: 'bg-red-500/10 text-red-400',
  skipped: 'bg-zinc-500/10 text-zinc-400',
};

function timeAgo(dateStr) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function CommitCard({ commit }) {
  const status = commit.analysisStatus;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl border border-bg-border bg-bg-surface p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs text-text-muted">{commit.sha.slice(0, 7)}</p>
          <h3 className="mt-1 text-sm font-medium text-text-primary">{commit.message}</h3>
          <p className="mt-1 text-xs text-text-secondary">
            {commit.author?.name} · {timeAgo(commit.committedAt)}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
            STATUS_STYLES[status] || STATUS_STYLES.pending
          }`}
        >
          {status}
        </span>
      </div>

      {status === 'analyzed' && commit.aiAnalysis && (
        <div className="mt-4 space-y-3 border-t border-bg-border pt-4 text-xs">
          <div>
            <p className="mb-1 font-medium text-text-secondary">What changed</p>
            <p className="text-text-primary">{commit.aiAnalysis.explanation}</p>
          </div>
          <div>
            <p className="mb-1 font-medium text-text-secondary">Why</p>
            <p className="text-text-primary">{commit.aiAnalysis.reason}</p>
          </div>
          <div>
            <p className="mb-1 font-medium text-text-secondary">Impact</p>
            <p className="text-text-primary">{commit.aiAnalysis.impact}</p>
          </div>

          {commit.aiAnalysis.relatedModules?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {commit.aiAnalysis.relatedModules.map((m) => (
                <span
                  key={m}
                  className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] text-accent"
                >
                  {m}
                </span>
              ))}
            </div>
          )}

          {commit.aiAnalysis.risks?.length > 0 && (
            <div>
              <p className="mb-1 font-medium text-amber-400">Possible risks</p>
              <ul className="list-inside list-disc space-y-0.5 text-text-secondary">
                {commit.aiAnalysis.risks.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {status === 'failed' && (
        <p className="mt-3 border-t border-bg-border pt-3 text-xs text-red-400">
          Analysis failed: {commit.analysisError || 'Unknown error'}
        </p>
      )}

      {(status === 'pending' || status === 'analyzing') && (
        <p className="mt-3 border-t border-bg-border pt-3 text-xs text-text-muted">
          AI analysis {status === 'analyzing' ? 'in progress…' : 'queued…'}
        </p>
      )}
    </motion.div>
  );
}
