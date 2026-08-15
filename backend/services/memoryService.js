const Memory = require('../models/Memory');
const embeddingService = require('./embeddingService');
const vectorStore = require('../vector/chromaClient');

class MemoryError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Heuristic importance score in [0,1]. Bigger diffs and flagged risks matter more;
 * this is a starting point, not a learned signal - revisit once there's usage data
 * (e.g. which memories actually get cited in chat answers).
 */
function scoreImportance({ additions = 0, deletions = 0, risks = [] }) {
  const sizeScore = Math.min((additions + deletions) / 300, 1) * 0.5; // caps out around a ~300-line change
  const riskScore = Math.min(risks.length / 3, 1) * 0.5;
  return Math.round((0.2 + sizeScore + riskScore) * 100) / 100 > 1
    ? 1
    : Math.round((0.2 + sizeScore + riskScore) * 100) / 100;
}

/**
 * Turns an analyzed Commit into a searchable Memory: embeds a text representation
 * of the AI analysis and upserts it into the vector store, then stores the
 * metadata/pointer in Mongo. Safe to call again for the same commit (upserts).
 */
async function createMemoryFromCommit(commit) {
  const { aiAnalysis } = commit;
  if (!aiAnalysis?.explanation) {
    throw new MemoryError('Commit has no AI analysis to build a memory from.', 400);
  }

  const summary = commit.message.split('\n')[0].slice(0, 140);
  const explanation = [
    aiAnalysis.explanation,
    aiAnalysis.reason ? `Reason: ${aiAnalysis.reason}` : '',
    aiAnalysis.impact ? `Impact: ${aiAnalysis.impact}` : '',
    aiAnalysis.risks?.length ? `Risks: ${aiAnalysis.risks.join('; ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const embedding = await embeddingService.generateEmbedding(`${summary}\n${explanation}`);
  const embeddingId = `commit_${commit._id}`;

  const memory = await Memory.findOneAndUpdate(
    { embeddingId },
    {
      project: commit.project,
      type: 'commit',
      summary,
      explanation,
      relatedFiles: commit.filesChanged.map((f) => f.path),
      relatedCommits: [commit._id],
      tags: aiAnalysis.relatedModules || [],
      importanceScore: scoreImportance({
        additions: commit.stats?.additions,
        deletions: commit.stats?.deletions,
        risks: aiAnalysis.risks,
      }),
      embeddingId,
      embeddingModel: embeddingService.currentModelName(),
      embeddedAt: new Date(),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await vectorStore.upsertMemory({
    id: embeddingId,
    embedding,
    document: explanation,
    metadata: {
      projectId: String(commit.project),
      memoryId: String(memory._id),
      type: 'commit',
      commitSha: commit.sha,
    },
  });

  return memory;
}

/**
 * Embeds the query and finds the topK nearest memories for a project, returning
 * them ordered nearest-first with their vector distance attached (smaller = closer).
 */
async function searchMemories(projectId, queryText, topK = 6) {
  const embedding = await embeddingService.generateEmbedding(queryText);
  const matches = await vectorStore.queryMemories({ embedding, projectId, topK });

  const memoryIds = matches.map((m) => m.metadata?.memoryId).filter(Boolean);
  const memories = await Memory.find({ _id: { $in: memoryIds } })
    .populate('relatedCommits', 'sha message htmlUrl')
    .lean();
  const byId = new Map(memories.map((m) => [String(m._id), m]));

  return matches
    .map((m) => {
      const memory = byId.get(m.metadata?.memoryId);
      return memory ? { ...memory, distance: m.distance } : null;
    })
    .filter(Boolean);
}

async function listMemories(projectId, { page = 1, limit = 20 } = {}) {
  const skip = (page - 1) * limit;
  const [memories, total] = await Promise.all([
    Memory.find({ project: projectId })
      .sort({ importanceScore: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Memory.countDocuments({ project: projectId }),
  ]);
  return { memories, total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function deleteMemoriesForProject(projectId) {
  await Memory.deleteMany({ project: projectId });
  await vectorStore.deleteMemoriesByProject(projectId);
}

module.exports = {
  MemoryError,
  createMemoryFromCommit,
  searchMemories,
  listMemories,
  deleteMemoriesForProject,
};
