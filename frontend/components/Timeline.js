'use client';

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';

const TYPE_STYLES = {
  architecture: { dot: 'bg-purple-400', label: 'Architecture' },
  folder: { dot: 'bg-sky-400', label: 'Folder' },
  commit: { dot: 'bg-accent', label: 'Commit' },
  file: { dot: 'bg-emerald-400', label: 'File' },
  manual: { dot: 'bg-zinc-400', label: 'Note' },
};

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function matchesQuery(event, query) {
  const style = TYPE_STYLES[event.type] || TYPE_STYLES.manual;
  const haystack = [
    event.title,
    event.description,
    style.label,
    event.type,
    ...(event.tags || []),
    ...(event.relatedCommits || []).map((c) => c.sha),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

export default function Timeline({ events }) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  const activeTypes = useMemo(() => {
    const present = new Set(events.map((e) => e.type));
    return Object.keys(TYPE_STYLES).filter((t) => present.has(t));
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((e) => {
      if (typeFilter !== 'all' && e.type !== typeFilter) return false;
      if (q && !matchesQuery(e, q)) return false;
      return true;
    });
  }, [events, query, typeFilter]);

  if (events.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-bg-border p-12 text-center">
        <p className="text-sm text-text-secondary">
          Nothing significant enough to show yet. Sync commits or lower the importance filter.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Search + filter bar */}
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-bg-border bg-bg-surface px-3 py-2">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="shrink-0 text-text-muted"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search timeline by title, description, tag, or commit..."
            className="w-full bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="shrink-0 text-text-muted hover:text-text-primary"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>

        {activeTypes.length > 1 && (
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-bg-border bg-bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none"
          >
            <option value="all">All types</option>
            {activeTypes.map((t) => (
              <option key={t} value={t}>
                {TYPE_STYLES[t].label}
              </option>
            ))}
          </select>
        )}
      </div>

      {(query || typeFilter !== 'all') && (
        <p className="mb-3 text-xs text-text-muted">
          {filteredEvents.length} of {events.length} event{events.length === 1 ? '' : 's'}
        </p>
      )}

      {filteredEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-bg-border p-12 text-center">
          <p className="text-sm text-text-secondary">No events match your search.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setTypeFilter('all');
            }}
            className="mt-2 text-xs text-accent hover:underline"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="relative pl-6">
          <div className="absolute bottom-0 left-[7px] top-1 w-px bg-bg-border" />
          <div className="space-y-6">
            {filteredEvents.map((event, i) => {
              const style = TYPE_STYLES[event.type] || TYPE_STYLES.manual;
              return (
                <motion.div
                  key={event.id || i}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: Math.min(i, 20) * 0.02 }}
                  className="relative"
                >
                  <span
                    className={`absolute -left-6 top-1.5 h-3 w-3 rounded-full ring-4 ring-bg ${style.dot}`}
                  />
                  <div className="rounded-2xl border border-bg-border bg-bg-surface p-4">
                    <div className="flex items-center gap-2 text-[10px] text-text-muted">
                      <span className="uppercase tracking-wide">{style.label}</span>
                      <span>·</span>
                      <span>{formatDate(event.date)}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-medium text-text-primary">{event.title}</h3>
                    <p className="mt-1 text-xs text-text-secondary">{event.description}</p>

                    {event.tags?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {event.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] text-accent"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                    {event.relatedCommits?.length > 0 && (
                      <a
                        href={event.relatedCommits[0].htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-block font-mono text-[10px] text-accent hover:text-accent-hover"
                      >
                        {event.relatedCommits[0].sha.slice(0, 7)} ↗
                      </a>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}