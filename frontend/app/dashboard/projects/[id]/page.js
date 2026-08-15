'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import ProtectedRoute from '../../../../components/ProtectedRoute';
import Sidebar from '../../../../components/Sidebar';
import CommitCard from '../../../../components/CommitCard';
import ChatWindow from '../../../../components/ChatWindow';
import Timeline from '../../../../components/Timeline';
import DependencyGraph from '../../../../components/DependencyGraph';
import DocsPanel from '../../../../components/DocsPanel';
import SearchBar from '../../../../components/SearchBar';
import {
  fetchProject,
  fetchCommits,
  triggerCommitBackfill,
  fetchTimeline,
  fetchDependencyGraph,
  buildDependencyGraph,
} from '../../../../lib/projects';

const POLL_INTERVAL_MS = 5000;
const TABS = [
  { id: 'commits', label: 'Commits' },
  { id: 'chat', label: 'Ask AI' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'deps', label: 'Dependencies' },
  { id: 'docs', label: 'Docs' },
];

function ProjectDetailContent() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [repository, setRepository] = useState(null);
  const [commits, setCommits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [backfilling, setBackfilling] = useState(false);
  const [tab, setTab] = useState('commits');
  const [actionError, setActionError] = useState('');

  const [timelineEvents, setTimelineEvents] = useState(null);
  const [depGraph, setDepGraph] = useState(null);
  const [buildingGraph, setBuildingGraph] = useState(false);

  const load = useCallback(async () => {
    const [projectData, commitData] = await Promise.all([fetchProject(id), fetchCommits(id)]);
    setProject(projectData.project);
    setRepository(projectData.repository);
    setCommits(commitData.commits);
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Lightweight polling so commit cards flip from "queued" -> "analyzed" without a manual refresh.
  // Production note: swap for a WebSocket/SSE push once several features (memory, deps) need
  // live updates too, rather than adding more polling loops per feature.
  useEffect(() => {
    const hasPending = commits.some((c) => ['pending', 'analyzing'].includes(c.analysisStatus));
    if (!hasPending) return;
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [commits, load]);

  useEffect(() => {
    if (tab === 'timeline' && timelineEvents === null) {
      fetchTimeline(id, 0).then(setTimelineEvents);
    }
    if (tab === 'deps' && depGraph === null) {
      fetchDependencyGraph(id).then(setDepGraph);
    }
  }, [tab, id, timelineEvents, depGraph]);

  async function handleBackfill() {
    setBackfilling(true);
    setActionError('');
    try {
      await triggerCommitBackfill(id);
      await load();
    } catch (err) {
      setActionError(err.response?.data?.error?.message || 'Failed to sync commits.');
    } finally {
      setBackfilling(false);
    }
  }

  async function handleBuildGraph() {
    setBuildingGraph(true);
    setActionError('');
    try {
      await buildDependencyGraph(id);
      // building runs in a queued worker - poll briefly for it to flip to 'ready'/'failed'
      let attempts = 0;
      const poll = setInterval(async () => {
        attempts += 1;
        const graph = await fetchDependencyGraph(id);
        if (graph.status === 'ready' || graph.status === 'failed' || attempts > 20) {
          setDepGraph(graph);
          setBuildingGraph(false);
          clearInterval(poll);
        }
      }, 3000);
    } catch (err) {
      setActionError(err.response?.data?.error?.message || 'Failed to start dependency graph build.');
      setBuildingGraph(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="flex">
      <Sidebar />

      <main className="min-h-screen flex-1 p-8">
        <Link href="/dashboard" className="text-xs text-text-muted hover:text-text-primary">
          ← Back to projects
        </Link>

        <div className="mt-3 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-text-primary">{project.name}</h1>
            <p className="mt-1 text-sm text-text-secondary">{project.description}</p>
            {repository && (
              <a
                href={repository.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-xs text-accent hover:text-accent-hover"
              >
                {repository.fullName} ↗
              </a>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <SearchBar projectId={id} />
            <button
              onClick={handleBackfill}
              disabled={backfilling}
              className="rounded-xl border border-bg-border px-4 py-2 text-sm text-text-secondary transition hover:text-text-primary disabled:opacity-50"
            >
              {backfilling ? 'Syncing…' : 'Sync commits'}
            </button>
          </div>
        </div>

        {actionError && (
          <div className="mt-4 flex items-center justify-between rounded-xl bg-red-500/10 px-4 py-2.5 text-xs text-red-400">
            <span>{actionError}</span>
            <button onClick={() => setActionError('')} className="ml-3 text-red-400/70 hover:text-red-400">
              ✕
            </button>
          </div>
        )}

        <div className="mt-8 grid grid-cols-3 gap-4">
          <div className="rounded-2xl border border-bg-border bg-bg-surface p-4">
            <p className="text-xs text-text-secondary">Files</p>
            <p className="mt-1 text-lg font-semibold text-text-primary">
              {project.stats?.totalFiles ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-bg-border bg-bg-surface p-4">
            <p className="text-xs text-text-secondary">Commits analyzed</p>
            <p className="mt-1 text-lg font-semibold text-text-primary">
              {project.stats?.totalCommitsAnalyzed ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-bg-border bg-bg-surface p-4">
            <p className="text-xs text-text-secondary">Stars</p>
            <p className="mt-1 text-lg font-semibold text-text-primary">
              {repository?.stars ?? 0}
            </p>
          </div>
        </div>

        <div className="mb-5 mt-10 flex w-fit gap-1 rounded-xl border border-bg-border bg-bg-surface p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-4 py-1.5 text-xs font-medium transition ${
                tab === t.id
                  ? 'bg-bg-elevated text-text-primary'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'commits' &&
          (commits.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-bg-border p-12 text-center">
              <p className="text-sm text-text-secondary">No commits ingested yet.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {commits.map((commit) => (
                <CommitCard key={commit.sha} commit={commit} />
              ))}
            </div>
          ))}

        {tab === 'chat' && <ChatWindow projectId={id} />}

        {tab === 'timeline' &&
          (timelineEvents === null ? (
            <div className="flex h-40 items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
            </div>
          ) : (
            <Timeline events={timelineEvents} />
          ))}

        {tab === 'deps' && (
          <div>
            <div className="mb-4 flex items-center justify-between">
              <p className="text-xs text-text-secondary">
                {depGraph?.generatedAt
                  ? `Last built ${new Date(depGraph.generatedAt).toLocaleString()}${depGraph.truncated ? ' · truncated to first 150 files' : ''}`
                  : 'Not built yet.'}
              </p>
              <button
                onClick={handleBuildGraph}
                disabled={buildingGraph}
                className="rounded-lg border border-bg-border px-3 py-1.5 text-xs text-text-secondary transition hover:text-text-primary disabled:opacity-50"
              >
                {buildingGraph ? 'Building…' : depGraph?.nodes?.length ? 'Rebuild graph' : 'Build graph'}
              </button>
            </div>
            {depGraph === null ? (
              <div className="flex h-40 items-center justify-center">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              </div>
            ) : (
              <DependencyGraph graph={depGraph} />
            )}
          </div>
        )}

        {tab === 'docs' && <DocsPanel projectId={id} />}
      </main>
    </div>
  );
}

export default function ProjectDetailPage() {
  return (
    <ProtectedRoute>
      <ProjectDetailContent />
    </ProtectedRoute>
  );
}
