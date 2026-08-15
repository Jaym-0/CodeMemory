import apiClient from './apiClient';

export async function fetchProjects(page = 1, limit = 20) {
  const { data } = await apiClient.get('/projects', { params: { page, limit } });
  return data.data;
}

export async function importProject(repo) {
  const { data } = await apiClient.post('/projects', { repo });
  return data.data;
}

export async function refreshProject(projectId) {
  const { data } = await apiClient.post(`/projects/${projectId}/refresh`);
  return data.data;
}

export async function deleteProject(projectId) {
  await apiClient.delete(`/projects/${projectId}`);
}

export async function getGithubStatus() {
  const { data } = await apiClient.get('/github/status');
  return data.data; // { connected: boolean }
}

export async function connectGithub() {
  const { data } = await apiClient.get('/github/oauth/url');
  window.location.href = data.data.url;
}

export async function fetchProject(projectId) {
  const { data } = await apiClient.get(`/projects/${projectId}`);
  return data.data; // { project, repository }
}

export async function fetchCommits(projectId, page = 1, limit = 20) {
  const { data } = await apiClient.get(`/projects/${projectId}/commits`, {
    params: { page, limit },
  });
  return data.data;
}

export async function fetchCommit(projectId, sha) {
  const { data } = await apiClient.get(`/projects/${projectId}/commits/${sha}`);
  return data.data.commit;
}

export async function triggerCommitBackfill(projectId) {
  const { data } = await apiClient.post(`/projects/${projectId}/commits/backfill`);
  return data.data;
}

export async function askQuestion(projectId, question, chatId) {
  const { data } = await apiClient.post(`/projects/${projectId}/chats/ask`, {
    question,
    chatId,
  });
  return data.data.chat;
}

export async function fetchChats(projectId) {
  const { data } = await apiClient.get(`/projects/${projectId}/chats`);
  return data.data.chats;
}

export async function fetchChat(projectId, chatId) {
  const { data } = await apiClient.get(`/projects/${projectId}/chats/${chatId}`);
  return data.data.chat;
}

export async function fetchTimeline(projectId, minImportance) {
  const { data } = await apiClient.get(`/projects/${projectId}/timeline`, {
    params: minImportance !== undefined ? { minImportance } : {},
  });
  return data.data.events;
}

export async function fetchDependencyGraph(projectId) {
  const { data } = await apiClient.get(`/projects/${projectId}/dependency-graph`);
  return data.data.graph;
}

export async function buildDependencyGraph(projectId) {
  const { data } = await apiClient.post(`/projects/${projectId}/dependency-graph/build`);
  return data.data;
}

export async function fetchDocs(projectId) {
  const { data } = await apiClient.get(`/projects/${projectId}/documentation`);
  return data.data.docs;
}

export async function fetchDoc(projectId, docId) {
  const { data } = await apiClient.get(`/projects/${projectId}/documentation/${docId}`);
  return data.data.doc;
}

export async function generateReadmeDoc(projectId) {
  const { data } = await apiClient.post(`/projects/${projectId}/documentation/readme`);
  return data.data.doc;
}

export async function generateFolderDoc(projectId, folderPath) {
  const { data } = await apiClient.post(`/projects/${projectId}/documentation/folder`, {
    folderPath,
  });
  return data.data.doc;
}

export async function generateFileDoc(projectId, filePath) {
  const { data } = await apiClient.post(`/projects/${projectId}/documentation/file`, {
    filePath,
  });
  return data.data.doc;
}

export async function searchProject(projectId, q) {
  const { data } = await apiClient.get(`/projects/${projectId}/search`, { params: { q } });
  return data.data;
}
