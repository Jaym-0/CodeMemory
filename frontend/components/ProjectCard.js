'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';

const STATUS_STYLES = {
  ready: 'bg-emerald-500/10 text-emerald-400',
  importing: 'bg-amber-500/10 text-amber-400',
  error: 'bg-red-500/10 text-red-400',
};

export default function ProjectCard({ project, onRefresh, onDelete, refreshing }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl border border-bg-border bg-bg-surface p-5 transition hover:border-bg-border/80"
    >
      <Link href={`/dashboard/projects/${project._id}`} className="block">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-sm font-medium text-text-primary hover:text-accent">
              {project.name}
            </h3>
            <p className="mt-1 line-clamp-2 text-xs text-text-secondary">
              {project.description || 'No description'}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
              STATUS_STYLES[project.status] || STATUS_STYLES.importing
            }`}
          >
            {project.status}
          </span>
        </div>

        <div className="mt-4 flex items-center gap-4 text-xs text-text-muted">
          <span>{project.stats?.totalFiles ?? 0} files</span>
          <span>{project.stats?.totalCommitsAnalyzed ?? 0} commits analyzed</span>
        </div>
      </Link>

      <div className="mt-4 flex gap-2 border-t border-bg-border pt-3">
        <button
          onClick={() => onRefresh(project._id)}
          disabled={refreshing}
          className="flex-1 rounded-lg border border-bg-border px-3 py-1.5 text-xs text-text-secondary transition hover:text-text-primary disabled:opacity-50"
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
        <button
          onClick={() => onDelete(project._id)}
          className="rounded-lg border border-bg-border px-3 py-1.5 text-xs text-red-400 transition hover:bg-red-500/10"
        >
          Delete
        </button>
      </div>
    </motion.div>
  );
}
