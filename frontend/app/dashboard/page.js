'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import ProtectedRoute from '../../components/ProtectedRoute';
import Sidebar from '../../components/Sidebar';
import ProjectCard from '../../components/ProjectCard';
import ImportRepoModal from '../../components/ImportRepoModal';
import { useAuth } from '../../lib/AuthContext';
import {
  fetchProjects,
  importProject,
  refreshProject,
  deleteProject,
  getGithubStatus,
  connectGithub,
} from '../../lib/projects';

function DashboardContent() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [githubConnected, setGithubConnected] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [refreshingId, setRefreshingId] = useState(null);
  const [banner, setBanner] = useState(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const { projects } = await fetchProjects();
      setProjects(projects);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
    getGithubStatus().then((s) => setGithubConnected(s.connected));
  }, [loadProjects]);

  // handle redirect back from GitHub OAuth
  useEffect(() => {
    const githubParam = searchParams.get('github');
    if (githubParam === 'connected') {
      setGithubConnected(true);
      setBanner({ type: 'success', message: 'GitHub connected.' });
      router.replace('/dashboard');
    } else if (githubParam === 'error') {
      setBanner({ type: 'error', message: 'Failed to connect GitHub. Please try again.' });
      router.replace('/dashboard');
    }
  }, [searchParams, router]);

  async function handleImport(repo) {
    await importProject(repo);
    await loadProjects();
  }

  async function handleRefresh(projectId) {
    setRefreshingId(projectId);
    try {
      await refreshProject(projectId);
      await loadProjects();
    } finally {
      setRefreshingId(null);
    }
  }

  async function handleDelete(projectId) {
    if (!confirm('Delete this project? This cannot be undone.')) return;
    await deleteProject(projectId);
    await loadProjects();
  }

  return (
    <div className="flex">
      <Sidebar />

      <main className="min-h-screen flex-1 p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold text-text-primary">
              Welcome, {user?.name?.split(' ')[0]}
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              {projects.length} project{projects.length === 1 ? '' : 's'} tracked
            </p>
          </div>
          <button
            onClick={logout}
            className="rounded-xl border border-bg-border px-4 py-2 text-sm text-text-secondary hover:text-text-primary"
          >
            Log out
          </button>
        </div>

        {banner && (
          <div
            className={`mt-4 rounded-xl px-4 py-2.5 text-xs ${
              banner.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-400'
                : 'bg-red-500/10 text-red-400'
            }`}
          >
            {banner.message}
          </div>
        )}

        <div className="mt-8 flex items-center gap-3">
          {!githubConnected ? (
            <button onClick={connectGithub} className="btn-primary w-auto px-5">
              Connect GitHub
            </button>
          ) : (
            <button
              onClick={() => setModalOpen(true)}
              className="btn-primary w-auto px-5"
            >
              + Import repository
            </button>
          )}
          {githubConnected && (
            <span className="text-xs text-text-muted">GitHub connected ✓</span>
          )}
        </div>

        <div className="mt-8">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-bg-border p-12 text-center">
              <p className="text-sm text-text-secondary">
                No projects yet. Connect GitHub and import your first repository.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard
                  key={project._id}
                  project={project}
                  onRefresh={handleRefresh}
                  onDelete={handleDelete}
                  refreshing={refreshingId === project._id}
                />
              ))}
            </div>
          )}
        </div>

        <ImportRepoModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onImport={handleImport}
        />
      </main>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <ProtectedRoute>
      <DashboardContent />
    </ProtectedRoute>
  );
}
