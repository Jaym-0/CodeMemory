const axios = require('axios');
const { github: githubConfig } = require('../config/env');

const GITHUB_API = 'https://api.github.com';
const MAX_TREE_ENTRIES = 5000;
const MAX_README_CHARS = 8000;
const MAX_FILE_CONTENT_CHARS = 12000;

class GithubApiError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

function githubClient(accessToken) {
  return axios.create({
    baseURL: GITHUB_API,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    timeout: 15000,
  });
}

/** Builds the URL the frontend redirects the user's browser to. */
function getAuthorizeUrl(state) {
  const params = new URLSearchParams({
    client_id: githubConfig.clientId,
    redirect_uri: githubConfig.redirectUri,
    scope: 'repo read:user', // 'repo' needed to read private repos the user picks
    state,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

/** Exchanges the OAuth `code` for an access token. */
async function exchangeCodeForToken(code) {
  try {
    const { data } = await axios.post(
      'https://github.com/login/oauth/access_token',
      {
        client_id: githubConfig.clientId,
        client_secret: githubConfig.clientSecret,
        code,
        redirect_uri: githubConfig.redirectUri,
      },
      { headers: { Accept: 'application/json' } }
    );
    if (data.error) {
      throw new GithubApiError(data.error_description || 'GitHub OAuth exchange failed.', 401);
    }
    return data.access_token;
  } catch (err) {
    if (err instanceof GithubApiError) throw err;
    throw new GithubApiError('Failed to exchange code with GitHub.', 502);
  }
}

async function getAuthenticatedGithubUser(accessToken) {
  const { data } = await githubClient(accessToken).get('/user');
  return data; // { login, avatar_url, ... }
}

/** Parses "owner/repo" or a full GitHub URL into { owner, repo }. */
function parseRepoIdentifier(input) {
  const trimmed = input.trim().replace(/\.git$/, '');
  const urlMatch = trimmed.match(/github\.com\/([^/]+)\/([^/]+)/i);
  if (urlMatch) return { owner: urlMatch[1], repo: urlMatch[2] };

  const shortMatch = trimmed.match(/^([^/]+)\/([^/]+)$/);
  if (shortMatch) return { owner: shortMatch[1], repo: shortMatch[2] };

  throw new GithubApiError('Provide a repo as "owner/repo" or a GitHub URL.', 400);
}

async function fetchRepoMetadata(accessToken, owner, repo) {
  try {
    const { data } = await githubClient(accessToken).get(`/repos/${owner}/${repo}`);
    return data;
  } catch (err) {
    if (err.response?.status === 404) {
      throw new GithubApiError('Repository not found or you lack access to it.', 404);
    }
    throw new GithubApiError('Failed to fetch repository metadata from GitHub.', 502);
  }
}

async function fetchLanguages(accessToken, owner, repo) {
  try {
    const { data } = await githubClient(accessToken).get(`/repos/${owner}/${repo}/languages`);
    return data; // { "JavaScript": 12345, ... }
  } catch {
    return {};
  }
}

async function fetchFileTree(accessToken, owner, repo, branch) {
  try {
    const { data } = await githubClient(accessToken).get(
      `/repos/${owner}/${repo}/git/trees/${branch}`,
      { params: { recursive: 1 } }
    );
    const entries = (data.tree || []).slice(0, MAX_TREE_ENTRIES).map((entry) => ({
      path: entry.path,
      type: entry.type === 'tree' ? 'tree' : 'blob',
      size: entry.size || 0,
      sha: entry.sha,
    }));
    return { entries, truncated: (data.tree || []).length > MAX_TREE_ENTRIES };
  } catch (err) {
    throw new GithubApiError('Failed to fetch file tree from GitHub.', 502);
  }
}

async function fetchReadme(accessToken, owner, repo) {
  try {
    const { data } = await githubClient(accessToken).get(`/repos/${owner}/${repo}/readme`, {
      headers: { Accept: 'application/vnd.github.raw+json' },
    });
    const content = typeof data === 'string' ? data : '';
    return content.slice(0, MAX_README_CHARS);
  } catch {
    return ''; // no README is not an error condition
  }
}

/** Lists commits on the default branch, newest first, paginated. */
async function fetchCommitList(accessToken, owner, repo, { branch, page = 1, perPage = 30 } = {}) {
  try {
    const { data } = await githubClient(accessToken).get(`/repos/${owner}/${repo}/commits`, {
      params: { sha: branch, page, per_page: perPage },
    });
    return data.map((c) => ({
      sha: c.sha,
      message: c.commit.message,
      htmlUrl: c.html_url,
      author: {
        name: c.commit.author?.name || 'Unknown',
        email: c.commit.author?.email || '',
        githubUsername: c.author?.login || null,
      },
      committedAt: c.commit.author?.date || c.commit.committer?.date,
    }));
  } catch (err) {
    throw new GithubApiError('Failed to fetch commit list from GitHub.', 502);
  }
}

/** Fetches full diff detail (file patches) for a single commit. */
async function fetchCommitDetail(accessToken, owner, repo, sha) {
  try {
    const { data } = await githubClient(accessToken).get(`/repos/${owner}/${repo}/commits/${sha}`);
    return {
      sha: data.sha,
      message: data.commit.message,
      htmlUrl: data.html_url,
      author: {
        name: data.commit.author?.name || 'Unknown',
        email: data.commit.author?.email || '',
        githubUsername: data.author?.login || null,
      },
      committedAt: data.commit.author?.date,
      stats: {
        additions: data.stats?.additions || 0,
        deletions: data.stats?.deletions || 0,
        changedFiles: (data.files || []).length,
      },
      files: (data.files || []).map((f) => ({
        path: f.filename,
        status: f.status,
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch || '', // binary files / very large diffs have no `patch`
      })),
    };
  } catch (err) {
    if (err.response?.status === 404) {
      throw new GithubApiError('Commit not found.', 404);
    }
    throw new GithubApiError('Failed to fetch commit detail from GitHub.', 502);
  }
}

/** Registers a push webhook on the repo. Safe to call repeatedly (GitHub dedupes by config URL+events). */
async function registerWebhook(accessToken, owner, repo, webhookUrl, secret) {
  try {
    await githubClient(accessToken).post(`/repos/${owner}/${repo}/hooks`, {
      name: 'web',
      active: true,
      events: ['push'],
      config: {
        url: webhookUrl,
        content_type: 'json',
        secret,
      },
    });
  } catch (err) {
    // Non-fatal: repo import should still succeed without a live webhook (backfill still works).
    console.warn(
      `[github] webhook registration failed for ${owner}/${repo}:`,
      err.response?.data?.message || err.message
    );
  }
}

/** Fetches raw text content of a single file at a given ref (defaults to the repo's default branch). */
async function fetchFileContent(accessToken, owner, repo, path, ref) {
  try {
    const { data } = await githubClient(accessToken).get(
      `/repos/${owner}/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}`,
      {
        params: ref ? { ref } : undefined,
        headers: { Accept: 'application/vnd.github.raw+json' },
      }
    );
    const content = typeof data === 'string' ? data : '';
    return content.slice(0, MAX_FILE_CONTENT_CHARS);
  } catch (err) {
    if (err.response?.status === 404) {
      throw new GithubApiError(`File not found: ${path}`, 404);
    }
    throw new GithubApiError(`Failed to fetch file content for ${path}.`, 502);
  }
}

module.exports = {
  GithubApiError,
  getAuthorizeUrl,
  exchangeCodeForToken,
  getAuthenticatedGithubUser,
  parseRepoIdentifier,
  fetchRepoMetadata,
  fetchLanguages,
  fetchFileTree,
  fetchReadme,
  fetchCommitList,
  fetchCommitDetail,
  registerWebhook,
  fetchFileContent,
};
