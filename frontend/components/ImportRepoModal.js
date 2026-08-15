'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export default function ImportRepoModal({ open, onClose, onImport }) {
  const [repo, setRepo] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onImport(repo);
      setRepo('');
      onClose();
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Import failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-bg-border bg-bg-surface p-6"
          >
            <h2 className="text-sm font-semibold text-text-primary">Import a repository</h2>
            <p className="mt-1 text-xs text-text-secondary">
              Paste a GitHub URL or "owner/repo".
            </p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-3">
              <input
                type="text"
                required
                autoFocus
                className="input-field"
                placeholder="vercel/next.js"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
              />

              {error && <p className="text-xs text-red-400">{error}</p>}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-xl border border-bg-border px-4 py-2.5 text-sm text-text-secondary hover:text-text-primary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="btn-primary flex-1">
                  {submitting ? 'Importing…' : 'Import'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
