const Chat = require('../models/Chat');
const Project = require('../models/Project');
const memoryService = require('./memoryService');
const aiService = require('./aiService');

class ChatError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const TOP_K = 6;
// matches "[1]", "[2, 3]", "[4][5]" etc. in the model's answer text
const CITATION_MARKER_RE = /\[(\d+)\]/g;

async function assertProjectOwnership(userId, projectId) {
  const project = await Project.findOne({ _id: projectId, owner: userId });
  if (!project) throw new ChatError('Project not found.', 404);
  return project;
}

/**
 * Pulls out every distinct [n] the model actually cited and maps it back to a
 * real memory/commit, so citations shown to the user are always grounded in
 * something that was truly retrieved - never invented by the model.
 */
function resolveCitations(answerText, memories) {
  const citedIndices = new Set();
  for (const match of answerText.matchAll(CITATION_MARKER_RE)) {
    citedIndices.add(parseInt(match[1], 10));
  }

  const citations = [];
  for (const idx of citedIndices) {
    const memory = memories[idx - 1]; // memories are 1-indexed in the prompt
    if (!memory) continue; // model hallucinated a [n] with no matching context - drop it
    const commit = memory.relatedCommits?.[0];
    citations.push({
      memory: memory._id,
      commit: commit?._id,
      label: commit ? `commit ${commit.sha.slice(0, 7)}` : memory.summary.slice(0, 40),
    });
  }
  return citations;
}

async function askQuestion(userId, projectId, question, chatId = null) {
  await assertProjectOwnership(userId, projectId);

  const memories = await memoryService.searchMemories(projectId, question, TOP_K);

  if (memories.length === 0) {
    const noContextAnswer =
      "I don't have any analyzed memories for this project yet, so I can't answer that. Try importing/syncing commits first.";
    return persistExchange(userId, projectId, chatId, question, noContextAnswer, []);
  }

  const indexedMemories = memories.map((m, i) => ({ ...m, index: i + 1 }));
  const answerText = await aiService.ragAnswer(
    question,
    indexedMemories.map((m) => ({ index: m.index, summary: m.summary, explanation: m.explanation }))
  );

  const citations = resolveCitations(answerText, indexedMemories);

  return persistExchange(userId, projectId, chatId, question, answerText, citations);
}

async function persistExchange(userId, projectId, chatId, question, answerText, citations) {
  let chat = chatId ? await Chat.findOne({ _id: chatId, project: projectId, user: userId }) : null;

  if (!chat) {
    chat = new Chat({
      project: projectId,
      user: userId,
      title: question.slice(0, 60),
      messages: [],
    });
  }

  chat.messages.push({ role: 'user', content: question });
  chat.messages.push({ role: 'assistant', content: answerText, citations });
  await chat.save();

  return chat;
}

async function listChats(userId, projectId, { page = 1, limit = 20 } = {}) {
  await assertProjectOwnership(userId, projectId);
  const skip = (page - 1) * limit;
  const [chats, total] = await Promise.all([
    Chat.find({ project: projectId, user: userId })
      .select('title createdAt updatedAt')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Chat.countDocuments({ project: projectId, user: userId }),
  ]);
  return { chats, total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function getChat(userId, projectId, chatId) {
  await assertProjectOwnership(userId, projectId);
  const chat = await Chat.findOne({ _id: chatId, project: projectId, user: userId })
    .populate('messages.citations.commit', 'sha message htmlUrl')
    .populate('messages.citations.memory', 'summary')
    .lean();
  if (!chat) throw new ChatError('Chat not found.', 404);
  return chat;
}

module.exports = { ChatError, askQuestion, listChats, getChat };
