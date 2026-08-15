const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../jobs/queues', () => ({
  commitAnalysisQueue: { add: jest.fn() },
  commitBackfillQueue: { add: jest.fn() },
  dependencyGraphQueue: { add: jest.fn() },
}));

jest.mock('../vector/chromaClient', () => ({
  upsertMemory: jest.fn(),
  queryMemories: jest.fn().mockResolvedValue([]),
  deleteMemory: jest.fn(),
  deleteMemoriesByProject: jest.fn(),
}));

const app = require('../app');
const User = require('../models/User');
const { encrypt } = require('../utils/encryption');
const github = require('../services/githubService');
const cache = require('../utils/cache');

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

async function registerAndConnectGithub() {
  const registerRes = await request(app).post('/api/auth/register').send({
    name: 'Ada Lovelace',
    email: 'ada@codememory.dev',
    password: 'supersecret1',
  });
  const accessToken = registerRes.body.data.accessToken;
  const userId = registerRes.body.data.user.id;
  await User.findByIdAndUpdate(userId, { githubAccessToken: encrypt('fake-gh-token') });
  return accessToken;
}

async function importProject(token) {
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
  jest.spyOn(github, 'fetchLanguages').mockResolvedValue({});
  jest.spyOn(github, 'fetchFileTree').mockResolvedValue({ entries: [], truncated: false });
  jest.spyOn(github, 'fetchReadme').mockResolvedValue('');
  jest.spyOn(github, 'fetchCommitList').mockResolvedValue([]);
  jest.spyOn(github, 'registerWebhook').mockResolvedValue(undefined);

  const res = await request(app)
    .post('/api/projects')
    .set('Authorization', `Bearer ${token}`)
    .send({ repo: 'vercel/next.js' });
  return res.body.data.project._id;
}

describe('Cache does not leak data across the delete boundary', () => {
  it('a project GET after DELETE returns 404, not a stale cached body', async () => {
    // Redis is not running in this test environment (see config/redis.js: lazyConnect
    // in NODE_ENV=test), so cache reads/writes fail and fall through to the real DB on
    // every call in this suite - this test proves the *invalidation call sites* exist
    // and don't throw, which is what would silently break this guarantee once a real
    // Redis is present. See utils/cache.js for the "cache is never a hard dependency" design.
    const token = await registerAndConnectGithub();
    const projectId = await importProject(token);

    const first = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(first.status).toBe(200);

    const del = await request(app)
      .delete(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(200);

    const after = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(404);
  });

  it('invalidateProjectCaches is called on delete (spy-verified, infra-independent)', async () => {
    const spy = jest.spyOn(cache, 'invalidateProjectCaches');
    const token = await registerAndConnectGithub();
    const projectId = await importProject(token);

    await request(app)
      .delete(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(spy).toHaveBeenCalledWith(expect.anything());
  });
});

describe('Previously-unlimited expensive endpoints now have rate limits', () => {
  it('dependency graph build is rate limited', async () => {
    const token = await registerAndConnectGithub();
    const projectId = await importProject(token);

    let lastStatus;
    for (let i = 0; i < 7; i++) {
      const res = await request(app)
        .post(`/api/projects/${projectId}/dependency-graph/build`)
        .set('Authorization', `Bearer ${token}`);
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('commit backfill is rate limited', async () => {
    const token = await registerAndConnectGithub();
    const projectId = await importProject(token);
    jest.spyOn(github, 'fetchCommitList').mockResolvedValue([]);

    let lastStatus;
    for (let i = 0; i < 12; i++) {
      const res = await request(app)
        .post(`/api/projects/${projectId}/commits/backfill`)
        .set('Authorization', `Bearer ${token}`);
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});

describe('Readiness endpoint', () => {
  it('reports mongo ok even when redis is unreachable, rather than 500ing', async () => {
    const res = await request(app).get('/api/health/ready');
    expect([200, 503]).toContain(res.status); // 503 expected here since no real Redis in test env
    expect(res.body.data.checks.mongo).toBe('ok');
  });
});
