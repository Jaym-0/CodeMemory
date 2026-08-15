'use client';

import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  fetchDocs,
  generateReadmeDoc,
  generateFolderDoc,
} from '../lib/projects';

const TYPE_LABELS = {
  readme: 'README',
  architecture: 'Architecture',
  folder: 'Folder',
  file: 'File',
};

export default function DocsPanel({ projectId }) {
  const [docs, setDocs] = useState([]);
  const [activeDoc, setActiveDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [folderInput, setFolderInput] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    const result = await fetchDocs(projectId);
    setDocs(result);
    if (!activeDoc && result.length > 0) setActiveDoc(result[0]);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleGenerateReadme() {
    setGenerating(true);
    setError('');
    try {
      const doc = await generateReadmeDoc(projectId);
      await load();
      setActiveDoc(doc);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to generate.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleGenerateFolder(e) {
    e.preventDefault();
    if (!folderInput.trim()) return;
    setGenerating(true);
    setError('');
    try {
      const doc = await generateFolderDoc(projectId, folderInput.trim());
      setFolderInput('');
      await load();
      setActiveDoc(doc);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to generate.');
    } finally {
      setGenerating(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="flex gap-4">
      <div className="w-64 shrink-0 space-y-3">
        <button
          onClick={handleGenerateReadme}
          disabled={generating}
          className="w-full rounded-xl border border-bg-border px-3 py-2 text-xs text-text-secondary transition hover:text-text-primary disabled:opacity-50"
        >
          {generating ? 'Generating…' : '+ Generate README'}
        </button>

        <form onSubmit={handleGenerateFolder} className="flex gap-1.5">
          <input
            type="text"
            placeholder="src/components"
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            className="input-field text-xs"
          />
          <button
            type="submit"
            disabled={generating}
            className="rounded-lg bg-accent px-3 py-2 text-xs text-white hover:bg-accent-hover disabled:opacity-50"
          >
            Go
          </button>
        </form>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <div className="space-y-1">
          {docs.length === 0 && (
            <p className="text-xs text-text-muted">No documentation generated yet.</p>
          )}
          {docs.map((doc) => (
            <button
              key={doc._id}
              onClick={() => setActiveDoc(doc)}
              className={`block w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                activeDoc?._id === doc._id
                  ? 'bg-bg-elevated text-text-primary'
                  : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary'
              }`}
            >
              <span className="mr-1.5 rounded-full bg-accent/10 px-1.5 py-0.5 text-[9px] text-accent">
                {TYPE_LABELS[doc.targetType] || doc.targetType}
              </span>
              {doc.title}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 rounded-2xl border border-bg-border bg-bg-surface p-6">
        {!activeDoc ? (
          <p className="text-sm text-text-secondary">
            Generate a README or pick a folder to see its documentation here.
          </p>
        ) : (
          <article className="prose prose-invert prose-sm max-w-none prose-headings:text-text-primary prose-p:text-text-secondary prose-strong:text-text-primary prose-li:text-text-secondary">
            <ReactMarkdown>{activeDoc.content}</ReactMarkdown>
          </article>
        )}
      </div>
    </div>
  );
}
