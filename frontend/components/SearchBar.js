'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { searchProject } from '../lib/projects';

const CATEGORY_LABELS = {
  files: 'Files',
  commits: 'Commits',
  memories: 'Memories',
  documentation: 'Docs',
  chats: 'Chats',
};

function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function SearchBar({ projectId }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const debouncedQuery = useDebounced(query);

  const runSearch = useCallback(async () => {
    if (!debouncedQuery.trim() || !projectId) {
      setResults(null);
      return;
    }
    setLoading(true);
    try {
      const data = await searchProject(projectId, debouncedQuery);
      setResults(data);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, projectId]);

  useEffect(() => {
    runSearch();
  }, [runSearch]);

  function close() {
    setOpen(false);
    setQuery('');
    setResults(null);
  }

  const hasResults =
    results && Object.values(results).some((arr) => Array.isArray(arr) && arr.length > 0);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={!projectId}
        className="flex items-center gap-2 rounded-lg border border-bg-border px-3 py-2 text-xs text-text-secondary transition hover:text-text-primary disabled:opacity-40"
      >
        <span className="text-text-muted">⌕</span>
        Search this project
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-24"
            onClick={close}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl rounded-2xl border border-bg-border bg-bg-surface p-4"
            >
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search files, commits, memories, docs, chats…"
                className="input-field"
              />

              <div className="mt-3 max-h-96 overflow-y-auto">
                {loading && <p className="p-3 text-xs text-text-muted">Searching…</p>}

                {!loading && query && !hasResults && (
                  <p className="p-3 text-xs text-text-muted">No results.</p>
                )}

                {!loading &&
                  results &&
                  Object.entries(results).map(([category, items]) =>
                    items?.length > 0 ? (
                      <div key={category} className="mb-3">
                        <p className="mb-1 px-1 text-[10px] font-medium uppercase tracking-wide text-text-muted">
                          {CATEGORY_LABELS[category] || category}
                        </p>
                        <div className="space-y-0.5">
                          {items.map((item, i) => (
                            <button
                              key={item._id || item.path || i}
                              onClick={() => {
                                if (category === 'files') {
                                  router.push(`/dashboard/projects/${projectId}?tab=deps`);
                                } else {
                                  router.push(`/dashboard/projects/${projectId}`);
                                }
                                close();
                              }}
                              className="block w-full rounded-lg px-2 py-1.5 text-left text-xs text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
                            >
                              {category === 'files' && (
                                <span className="font-mono">{item.path}</span>
                              )}
                              {category === 'commits' && (
                                <span>
                                  <span className="font-mono text-text-muted">
                                    {item.sha.slice(0, 7)}
                                  </span>{' '}
                                  {item.message.split('\n')[0]}
                                </span>
                              )}
                              {category === 'memories' && <span>{item.summary}</span>}
                              {category === 'documentation' && <span>{item.title}</span>}
                              {category === 'chats' && <span>{item.title}</span>}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null
                  )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
