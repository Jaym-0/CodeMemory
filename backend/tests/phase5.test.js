const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../jobs/queues', () => ({
  commitAnalysisQueue: {
    add: jest.fn(async (name, data) => {
      const commitService = require('../services/commitService');
      await commitService.analyzeCommitById(data.commitId, data.userId);
    }),
  },
  commitBackfillQueue: { add: jest.fn() },
  dependencyGraphQueue: {
    add: jest.fn(async (name, data) => {
      const dependencyService = require('../services/dependencyService');
      await dependencyService.runBuild(data.projectId, data.userId);
    }),
  },
}));

jest.mock('../vector/chromaClient', () => {
  const store = new Map();
  function cosineSim(a, b) {
    const dot = a.reduce((sum, v, i) => sum + v * b[i], 0);
    const magA = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
    const magB = Math.sqrt(b.reduce((s, v) => s + v * v, 0));
    return dot / (magA * magB || 1);
  }
  return {
    upsertMemory: jest.fn(async ({ id, embedding, metadata, document }) => {
      store.set(id, { embedding, metadata, document });
    }),
    queryMemories: jest.fn(async ({ embedding, projectId, topK }) => {
      const candidates = [...store.entries()]
        .filter(([, v]) => v.metadata.projectId === String(projectId))
        .map(([id, v]) => ({
          id,
          document: v.document,
          metadata: v.metadata,
          distance: 1 - cosineSim(embedding, v.embedding),
        }))
        .sort((a, b) => a.distance - b.distance);
      return candidates.slice(0, topK);
    }),
    deleteMemory: jest.fn(),
    deleteMemoriesByProject: jest.fn(async (projectId) => {
      for (const [id, v] of store) {
        if (v.metadata.projectId === String(projectId)) store.delete(id);
      }
    }),
  };
});

const app = require('../app');
const User = require('../models/User');
const { encrypt } = require('../utils/encryption');
const github = require('../services/githubService');
const aiService = require('../services/aiService');
const embeddingService = require('../services/embeddingService');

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

function fakeEmbed(text) {
  const vec = new Array(16).fill(0);
  for (let i = 0; i < text.length; i++) vec[i % 16] += text.charCodeAt(i);
  return vec;
}

async function setupProject() {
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
    name: 'demo-app',
    full_name: 'acme/demo-app',
    html_url: 'https://github.com/acme/demo-app',
    default_branch: 'main',
    private: false,
    description: 'A demo app',
    stargazers_count: 42,
    owner: { login: 'acme' },
  });
  jest.spyOn(github, 'fetchLanguages').mockResolvedValue({ JavaScript: 100 });
  jest.spyOn(github, 'fetchFileTree').mockResolvedValue({
    entries: [
      { path: 'src/index.js', type: 'blob', size: 200, sha: 's1' },
      { path: 'src/auth.js', type: 'blob', size: 300, sha: 's2' },
      { path: 'src/utils/helpers.js', type: 'blob', size: 100, sha: 's3' },
      { path: 'src/utils', type: 'tree', size: 0, sha: 's4' },
      { path: 'src', type: 'tree', size: 0, sha: 's5' },
    ],
    truncated: false,
  });
  jest.spyOn(github, 'fetchReadme').mockResolvedValue('# demo-app\nA demo.');
  jest.spyOn(github, 'fetchCommitList').mockResolvedValue([]);
  jest.spyOn(github, 'registerWebhook').mockResolvedValue(undefined);
  jest.spyOn(embeddingService, 'generateEmbedding').mockImplementation(async (text) => fakeEmbed(text));
  jest
    .spyOn(aiService, 'generateText')
    .mockResolvedValue('This project is a demo app using JavaScript with a src/ layout.');

  const importRes = await request(app)
    .post('/api/projects')
    .set('Authorization', `Bearer ${token}`)
    .send({ repo: 'acme/demo-app' });

  return { token, projectId: importRes.body.data.project._id };
}

describe('Architecture memories (repo-level, Phase 5 gap-fill from Phase 4)', () => {
  it('generates an architecture memory and folder memories on import', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .get(`/api/projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${token}`);

    const types = res.body.data.memories.map((m) => m.type);
    expect(types).toContain('architecture');
    expect(types).toContain('folder');
  });
});

describe('Dependency graph', () => {
  it('builds a graph resolving relative imports between known files', async () => {
    const { token, projectId } = await setupProject();

    jest.spyOn(github, 'fetchFileContent').mockImplementation(async (_t, _o, _r, path) => {
      if (path === 'src/index.js') return `import { login } from './auth';\nimport helper from './utils/helpers';`;
      if (path === 'src/auth.js') return `import axios from 'axios';\nexport function login() {}`;
      return `export default function helper() {}`;
    });

    const buildRes = await request(app)
      .post(`/api/projects/${projectId}/dependency-graph/build`)
      .set('Authorization', `Bearer ${token}`);
    expect(buildRes.status).toBe(202);

    const res = await request(app)
      .get(`/api/projects/${projectId}/dependency-graph`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const { graph } = res.body.data;
    expect(graph.status).toBe('ready');
    expect(graph.nodes.map((n) => n.path)).toEqual(
      expect.arrayContaining(['src/index.js', 'src/auth.js', 'src/utils/helpers.js'])
    );
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: 'src/index.js', to: 'src/auth.js' },
        { from: 'src/index.js', to: 'src/utils/helpers.js' },
      ])
    );
    // axios is an npm package, not a relative import - must NOT appear as an edge target
    expect(graph.edges.some((e) => e.to.includes('axios'))).toBe(false);
  });
});

describe('Documentation generator', () => {
  it('generates and stores a README doc', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .post(`/api/projects/${projectId}/documentation/readme`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(201);
    expect(res.body.data.doc.targetType).toBe('readme');
    expect(res.body.data.doc.content).toMatch(/demo app/i);
  });

  it('generates a folder doc for an existing folder', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .post(`/api/projects/${projectId}/documentation/folder`)
      .set('Authorization', `Bearer ${token}`)
      .send({ folderPath: 'src/utils' });

    expect(res.status).toBe(201);
    expect(res.body.data.doc.targetType).toBe('folder');
  });

  it('404s a folder doc request for a folder with no files', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .post(`/api/projects/${projectId}/documentation/folder`)
      .set('Authorization', `Bearer ${token}`)
      .send({ folderPath: 'does/not/exist' });

    expect(res.status).toBe(404);
  });
});

describe('Timeline', () => {
  it('includes architecture/folder memories even with zero commits', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .get(`/api/projects/${projectId}/timeline`)
      .set('Authorization', `Bearer ${token}`)
      .query({ minImportance: 0 });

    expect(res.status).toBe(200);
    expect(res.body.data.events.length).toBeGreaterThan(0);
    expect(res.body.data.events.some((e) => e.type === 'architecture')).toBe(true);
  });
});

describe('Global search', () => {
  it('finds a memory and a file matching the query', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .get(`/api/projects/${projectId}/search`)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'auth' });

    expect(res.status).toBe(200);
    expect(res.body.data.files.some((f) => f.path === 'src/auth.js')).toBe(true);
  });

  it('returns empty categories for a blank query rather than erroring', async () => {
    const { token, projectId } = await setupProject();

    const res = await request(app)
      .get(`/api/projects/${projectId}/search`)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: '' });

    expect(res.status).toBe(200);
    expect(res.body.data.files).toEqual([]);
  });
});
