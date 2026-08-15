const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../app');
const User = require('../models/User');
const { encrypt } = require('../utils/encryption');
const github = require('../services/githubService');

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

const mockMetadata = {
  id: 1,
  name: 'next.js',
  full_name: 'vercel/next.js',
  html_url: 'https://github.com/vercel/next.js',
  default_branch: 'canary',
  private: false,
  description: 'The React Framework',
  stargazers_count: 120000,
  owner: { login: 'vercel' },
};

function mockGithub() {
  jest.spyOn(github, 'fetchRepoMetadata').mockResolvedValue(mockMetadata);
  jest.spyOn(github, 'fetchLanguages').mockResolvedValue({ JavaScript: 100, TypeScript: 50 });
  jest.spyOn(github, 'fetchFileTree').mockResolvedValue({
    entries: [
      { path: 'package.json', type: 'blob', size: 500, sha: 'abc' },
      { path: 'src', type: 'tree', size: 0, sha: 'def' },
    ],
    truncated: false,
  });
  jest.spyOn(github, 'fetchReadme').mockResolvedValue('# next.js');
}

describe('Project import flow', () => {
  it('rejects import without GitHub connected', async () => {
    const registerRes = await request(app).post('/api/auth/register').send({
      name: 'Grace Hopper',
      email: 'grace@codememory.dev',
      password: 'supersecret1',
    });
    const token = registerRes.body.data.accessToken;

    const res = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo: 'vercel/next.js' });

    expect(res.status).toBe(428);
  });

  it('imports a project end-to-end', async () => {
    const token = await registerAndConnectGithub();
    mockGithub();

    const res = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo: 'https://github.com/vercel/next.js' });

    expect(res.status).toBe(201);
    expect(res.body.data.project.status).toBe('ready');
    expect(res.body.data.repository.fullName).toBe('vercel/next.js');
    expect(res.body.data.repository.fileTree).toHaveLength(2);
  });

  it('lists imported projects', async () => {
    const token = await registerAndConnectGithub();
    mockGithub();
    await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo: 'vercel/next.js' });

    const res = await request(app)
      .get('/api/projects')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.projects).toHaveLength(1);
    expect(res.body.data.total).toBe(1);
  });

  it('refreshes a project', async () => {
    const token = await registerAndConnectGithub();
    mockGithub();
    const importRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo: 'vercel/next.js' });
    const projectId = importRes.body.data.project._id;

    const res = await request(app)
      .post(`/api/projects/${projectId}/refresh`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.project.status).toBe('ready');
  });

  it('deletes a project', async () => {
    const token = await registerAndConnectGithub();
    mockGithub();
    const importRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo: 'vercel/next.js' });
    const projectId = importRes.body.data.project._id;

    const res = await request(app)
      .delete(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);

    const getRes = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(404);
  });
});
