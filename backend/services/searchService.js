const Project = require('../models/Project');
const Commit = require('../models/Commit');
const Memory = require('../models/Memory');
const Documentation = require('../models/Documentation');
const Chat = require('../models/Chat');
const projectRepo = require('../repositories/projectRepository');

class SearchError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const RESULT_LIMIT_PER_CATEGORY = 8;

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function assertProjectOwnership(userId, projectId) {
  const project = await Project.findOne({ _id: projectId, owner: userId });
  if (!project) throw new SearchError('Project not found.', 404);
  return project;
}

/**
 * Regex-based search across all categories the spec calls out. This is fine for
 * a single project's corpus size; if query volume or corpus size grows, swap the
 * regex scans below for MongoDB Atlas Search (or a dedicated search index) without
 * changing this function's return shape.
 */
async function search(userId, projectId, queryText) {
  await assertProjectOwnership(userId, projectId);

  const trimmed = queryText.trim();
  if (!trimmed) {
    return { files: [], commits: [], memories: [], documentation: [], chats: [] };
  }
  const regex = new RegExp(escapeRegex(trimmed), 'i');

  const [repository, commits, memories, documentation, chats] = await Promise.all([
    projectRepo.findRepositoryByProject(projectId),
    Commit.find({ project: projectId, message: regex })
      .select('sha message htmlUrl committedAt analysisStatus')
      .sort({ committedAt: -1 })
      .limit(RESULT_LIMIT_PER_CATEGORY)
      .lean(),
    Memory.find({
      project: projectId,
      $or: [{ summary: regex }, { explanation: regex }, { tags: regex }],
    })
      .select('type summary explanation tags importanceScore')
      .sort({ importanceScore: -1 })
      .limit(RESULT_LIMIT_PER_CATEGORY)
      .lean(),
    Documentation.find({ project: projectId, $or: [{ title: regex }, { content: regex }] })
      .select('targetType targetPath title')
      .limit(RESULT_LIMIT_PER_CATEGORY)
      .lean(),
    Chat.find({ project: projectId, user: userId, 'messages.content': regex })
      .select('title updatedAt')
      .sort({ updatedAt: -1 })
      .limit(RESULT_LIMIT_PER_CATEGORY)
      .lean(),
  ]);

  const files = (repository?.fileTree || [])
    .filter((f) => f.type === 'blob' && regex.test(f.path))
    .slice(0, RESULT_LIMIT_PER_CATEGORY)
    .map((f) => ({ path: f.path, size: f.size }));

  return { files, commits, memories, documentation, chats };
}

module.exports = { SearchError, search };
