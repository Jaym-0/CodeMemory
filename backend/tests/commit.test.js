const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Mock the BullMQ queue so `commitAnalysisQueue.add` runs the job body immediately
// instead of touching Redis - keeps this an integration test, not requiring infra.
jest.mock('../jobs/queues', () => ({
  commitAnalysisQueue: {
    add: jest.fn(async (name, data) => {
      const commitService = require('../services/commitService');
      await commitService.analyzeCommitById(data.commitId, data.userId);
    }),
  },
  commitBackfillQueue: { add: jest.fn() },
}));

const app = require('../app');
const User = require('../models/User');
const Commit = require('../models/Commit');
const { encrypt } = require('../utils/encryption');
const github = require('../services/githubService');
const aiService = require('../services/aiService');

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

afterEach(async () => {
  await mongoose.connection.db.dropDatabase();
  jest.restoreAllMocks();
});

async function setupProjectWithRepo() {
  const registerRes = await request(app).post('/api/auth/register').send({
    name: 'Ada Lovelace',
    email: 'ada@codememory.dev',
    password: 'supersecret1',
  });
  const token = registerRes.body.data.accessToken;
  const userId = registerRes.body.data.user.id;
  await User.findByIdAndUpdate(userId, { githubAccessToken: encrypt('fake-gh-token') });

  jest.spyOn(github, 'fetchRepoMetadata').mockResolvedValue({
    id: 1,
    name: 'next.js',
    full_name: 'vercel/next.js',
    html_url: 'https://github.com/vercel/next.js',
    default_branch: 'canary',
    private: false,
    description: 'The React Framework',
    stargazers_count: 1000,
    owner: { login: 'vercel' },
  });
  jest.spyOn(github, 'fetchLanguages').mockResolvedValue({ JavaScript: 100 });
  jest.spyOn(github, 'fetchFileTree').mockResolvedValue({ entries: [], truncated: false });
  jest.spyOn(github, 'fetchReadme').mockResolvedValue('# next.js');
  jest.spyOn(github, 'fetchCommitList').mockResolvedValue([
    {
      sha: 'abc123',
      message: 'fix: correct off-by-one in pagination',
      htmlUrl: 'https://github.com/vercel/next.js/commit/abc123',
      author: { name: 'Ada Lovelace', email: 'ada@codememory.dev', githubUsername: 'ada' },
      committedAt: new Date().toISOString(),
    },
  ]);
  jest.spyOn(github, 'fetchCommitDetail').mockResolvedValue({
    sha: 'abc123',
    message: 'fix: correct off-by-one in pagination',
    htmlUrl: 'https://github.com/vercel/next.js/commit/abc123',
    author: { name: 'Ada Lovelace', email: 'ada@codememory.dev', githubUsername: 'ada' },
    committedAt: new Date().toISOString(),
    stats: { additions: 3, deletions: 1, changedFiles: 1 },
    files: [
      {
        path: 'src/pagination.js',
        status: 'modified',
        additions: 3,
        deletions: 1,
        patch: '@@ -10,1 +10,3 @@\n- const end = start + limit;\n+ const end = start + limit - 1;',
      },
    ],
  });
  jest.spyOn(github, 'registerWebhook').mockResolvedValue(undefined);

  jest.spyOn(aiService, 'analyzeCommit').mockResolvedValue({
    explanation: 'Fixes an off-by-one error in the pagination boundary calculation.',
    reason: 'The previous end index included one extra item beyond the intended page size.',
    impact: 'Any UI or API consumer relying on paginated results will now get correct page sizes.',
    relatedModules: ['pagination'],
    risks: [],
  });

  const importRes = await request(app)
    .post('/api/projects')
    .set('Authorization', `Bearer ${token}`)
    .send({ repo: 'vercel/next.js' });

  return { token, projectId: importRes.body.data.project._id };
}

describe('Commit analyzer', () => {
  it('backfills and analyzes commits on project import', async () => {
    const { projectId } = await setupProjectWithRepo();

    const commits = await Commit.find({ project: projectId });
    expect(commits).toHaveLength(1);
    expect(commits[0].analysisStatus).toBe('analyzed');
    expect(commits[0].aiAnalysis.explanation).toMatch(/off-by-one/i);
    expect(commits[0].aiAnalysis.relatedModules).toContain('pagination');
  });

  it('lists commits for a project via the API', async () => {
    const { token, projectId } = await setupProjectWithRepo();

    const res = await request(app)
      .get(`/api/projects/${projectId}/commits`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.commits).toHaveLength(1);
    expect(res.body.data.commits[0].sha).toBe('abc123');
  });

  it('gets a single commit by sha', async () => {
    const { token, projectId } = await setupProjectWithRepo();

    const res = await request(app)
      .get(`/api/projects/${projectId}/commits/abc123`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.commit.aiAnalysis.explanation).toBeTruthy();
  });

  it('marks a commit failed if the AI call errors, without crashing the request', async () => {
    const { token, projectId } = await setupProjectWithRepo();
    await Commit.deleteMany({ project: projectId });

    jest.spyOn(github, 'fetchCommitList').mockResolvedValue([
      {
        sha: 'def456',
        message: 'chore: bump deps',
        htmlUrl: 'https://github.com/vercel/next.js/commit/def456',
        author: { name: 'Ada Lovelace', email: 'ada@codememory.dev', githubUsername: 'ada' },
        committedAt: new Date().toISOString(),
      },
    ]);
    jest.spyOn(github, 'fetchCommitDetail').mockResolvedValue({
      sha: 'def456',
      message: 'chore: bump deps',
      htmlUrl: 'https://github.com/vercel/next.js/commit/def456',
      author: { name: 'Ada Lovelace', email: 'ada@codememory.dev', githubUsername: 'ada' },
      committedAt: new Date().toISOString(),
      stats: { additions: 1, deletions: 1, changedFiles: 1 },
      files: [{ path: 'package.json', status: 'modified', additions: 1, deletions: 1, patch: '' }],
    });
    jest.spyOn(aiService, 'analyzeCommit').mockRejectedValue(new Error('AI provider timeout'));

    const res = await request(app)
      .post(`/api/projects/${projectId}/commits/backfill`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);

    const commit = await Commit.findOne({ project: projectId, sha: 'def456' });
    expect(commit.analysisStatus).toBe('failed');
    expect(commit.analysisError).toMatch(/timeout/i);
  });
});
