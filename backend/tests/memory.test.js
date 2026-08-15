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
}));

// In-memory fake vector store so tests don't need a real Chroma server running.
jest.mock('../vector/chromaClient', () => {
  const store = new Map(); // id -> { embedding, metadata, document }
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
    __store: store,
  };
});

const app = require('../app');
const User = require('../models/User');
const Memory = require('../models/Memory');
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

// Deterministic fake embeddings: hash the text into a small fixed-size vector so
// semantically-different strings land far apart and identical strings land together.
function fakeEmbed(text) {
  const vec = new Array(16).fill(0);
  for (let i = 0; i < text.length; i++) {
    vec[i % 16] += text.charCodeAt(i);
  }
  return vec;
}

async function setupProjectWithAnalyzedCommit() {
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
      message: 'feat: switch auth to JWT',
      htmlUrl: 'https://github.com/vercel/next.js/commit/abc123',
      author: { name: 'Ada Lovelace', email: 'ada@codememory.dev', githubUsername: 'ada' },
      committedAt: new Date().toISOString(),
    },
  ]);
  jest.spyOn(github, 'fetchCommitDetail').mockResolvedValue({
    sha: 'abc123',
    message: 'feat: switch auth to JWT',
    htmlUrl: 'https://github.com/vercel/next.js/commit/abc123',
    author: { name: 'Ada Lovelace', email: 'ada@codememory.dev', githubUsername: 'ada' },
    committedAt: new Date().toISOString(),
    stats: { additions: 40, deletions: 10, changedFiles: 2 },
    files: [
      { path: 'src/auth.js', status: 'modified', additions: 30, deletions: 5, patch: '+jwt.sign' },
      { path: 'src/middleware.js', status: 'modified', additions: 10, deletions: 5, patch: '+verify' },
    ],
  });
  jest.spyOn(github, 'registerWebhook').mockResolvedValue(undefined);

  jest.spyOn(aiService, 'analyzeCommit').mockResolvedValue({
    explanation: 'Authentication was switched from session cookies to JWT-based tokens.',
    reason: 'To support stateless auth across the API and enable mobile clients.',
    impact: 'All login and protected-route middleware now depend on JWT verification.',
    relatedModules: ['auth', 'middleware'],
    risks: ['Existing sessions will be invalidated on deploy.'],
  });

  jest.spyOn(embeddingService, 'generateEmbedding').mockImplementation(async (text) =>
    fakeEmbed(text)
  );

  const importRes = await request(app)
    .post('/api/projects')
    .set('Authorization', `Bearer ${token}`)
    .send({ repo: 'vercel/next.js' });

  return { token, projectId: importRes.body.data.project._id };
}

describe('Memory Engine', () => {
  it('creates a Memory from an analyzed commit', async () => {
    const { projectId } = await setupProjectWithAnalyzedCommit();

    const memories = await Memory.find({ project: projectId });
    expect(memories).toHaveLength(1);
    expect(memories[0].tags).toContain('auth');
    expect(memories[0].explanation).toMatch(/JWT/i);
    expect(memories[0].importanceScore).toBeGreaterThan(0);
  });

  it('lists memories via the API', async () => {
    const { token, projectId } = await setupProjectWithAnalyzedCommit();

    const res = await request(app)
      .get(`/api/projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.memories).toHaveLength(1);
  });
});

describe('RAG Chat', () => {
  it('answers a question grounded in memories, with citations', async () => {
    const { token, projectId } = await setupProjectWithAnalyzedCommit();

    jest
      .spyOn(aiService, 'ragAnswer')
      .mockResolvedValue('Authentication was switched to JWT-based tokens [1].');

    const res = await request(app)
      .post(`/api/projects/${projectId}/chats/ask`)
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'Why was authentication changed?' });

    expect(res.status).toBe(200);
    const { chat } = res.body.data;
    expect(chat.messages).toHaveLength(2);
    expect(chat.messages[0].role).toBe('user');
    expect(chat.messages[1].role).toBe('assistant');
    expect(chat.messages[1].content).toMatch(/JWT/i);
    expect(chat.messages[1].citations).toHaveLength(1);
    expect(chat.messages[1].citations[0].label).toMatch(/abc123/);
  });

  it('continues an existing chat when chatId is passed', async () => {
    const { token, projectId } = await setupProjectWithAnalyzedCommit();
    jest.spyOn(aiService, 'ragAnswer').mockResolvedValue('JWT was introduced [1].');

    const first = await request(app)
      .post(`/api/projects/${projectId}/chats/ask`)
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'Why was authentication changed?' });
    const chatId = first.body.data.chat._id;

    const second = await request(app)
      .post(`/api/projects/${projectId}/chats/ask`)
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'What else changed?', chatId });

    expect(second.status).toBe(200);
    expect(second.body.data.chat._id).toBe(chatId);
    expect(second.body.data.chat.messages).toHaveLength(4);
  });

  it('does not hallucinate a citation for an [n] the model invents beyond context length', async () => {
    const { token, projectId } = await setupProjectWithAnalyzedCommit();
    // model cites [1] (valid) and [9] (doesn't exist in a 1-memory context)
    jest.spyOn(aiService, 'ragAnswer').mockResolvedValue('JWT was introduced [1][9].');

    const res = await request(app)
      .post(`/api/projects/${projectId}/chats/ask`)
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'Why?' });

    const citations = res.body.data.chat.messages[1].citations;
    expect(citations).toHaveLength(1); // [9] silently dropped, not fabricated
  });
});
