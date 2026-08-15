const aiService = require('./aiService');
const embeddingService = require('./embeddingService');
const Memory = require('../models/Memory');
const vectorStore = require('../vector/chromaClient');

const ARCHITECTURE_SYSTEM_PROMPT = `You are a senior software architect writing a concise architecture overview for a new engineer joining the project.
Given the repo's README, tech stack (languages by byte count), and a sample of its file tree, write 3-5 sentences covering: what the project appears to do, the overall structure/pattern you can infer, and the primary tech stack. Do not invent specifics not supported by the given information. Plain prose, no markdown headers.`;

const FOLDER_SYSTEM_PROMPT = `You are a senior software engineer explaining what a specific top-level folder in a repository is for, to a new teammate.
Given the folder's path and the list of files/subfolders directly inside it, write 1-3 sentences on its likely purpose, inferred from naming conventions and file types. If the purpose is unclear from names alone, say so briefly rather than guessing. Plain prose, no markdown.`;

function buildFileTreeSample(fileTree, maxEntries = 150) {
  return fileTree
    .filter((e) => e.type === 'blob')
    .slice(0, maxEntries)
    .map((e) => e.path)
    .join('\n');
}

async function embedAndSaveMemory({ project, type, summary, explanation, relatedFiles, tags }) {
  const embeddingId = `${type}_${project}_${Buffer.from(summary).toString('base64').slice(0, 24)}`;
  const embedding = await embeddingService.generateEmbedding(`${summary}\n${explanation}`);

  const memory = await Memory.findOneAndUpdate(
    { embeddingId },
    {
      project,
      type,
      summary,
      explanation,
      relatedFiles: relatedFiles || [],
      relatedCommits: [],
      tags: tags || [],
      importanceScore: type === 'architecture' ? 0.9 : 0.6, // architecture overview surfaces first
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
    metadata: { projectId: String(project), memoryId: String(memory._id), type },
  });

  return memory;
}

/**
 * Generates one architecture-summary memory and one memory per top-level folder.
 * Called (non-fatally) after a project import/refresh finishes syncing its repo.
 */
async function generateArchitectureMemories(project, repository) {
  const fileTreeSample = buildFileTreeSample(repository.fileTree);
  const languageList = Object.keys(repository.languages || {}).join(', ') || 'unknown';

  const archExplanation = await aiService.generateText(
    ARCHITECTURE_SYSTEM_PROMPT,
    `README:\n${repository.readmeContent || '(no README)'}\n\nLanguages: ${languageList}\n\nFile tree sample:\n${fileTreeSample}`
  );

  const archMemory = await embedAndSaveMemory({
    project: project._id,
    type: 'architecture',
    summary: `Architecture overview: ${repository.fullName}`,
    explanation: archExplanation,
    tags: ['architecture'],
  });

  // Group blobs by their top-level folder (root-level files are skipped - too granular to summarize)
  const topLevelFolders = new Map();
  for (const entry of repository.fileTree) {
    const parts = entry.path.split('/');
    if (parts.length < 2) continue;
    const folder = parts[0];
    if (!topLevelFolders.has(folder)) topLevelFolders.set(folder, []);
    topLevelFolders.get(folder).push(entry.path);
  }

  const folderMemories = [];
  // Cap folder count so a monorepo doesn't trigger dozens of AI calls on one import.
  const foldersToSummarize = [...topLevelFolders.entries()].slice(0, 15);

  for (const [folder, files] of foldersToSummarize) {
    try {
      const explanation = await aiService.generateText(
        FOLDER_SYSTEM_PROMPT,
        `Folder: /${folder}\n\nContents:\n${files.slice(0, 60).join('\n')}`
      );
      const memory = await embedAndSaveMemory({
        project: project._id,
        type: 'folder',
        summary: `/${folder}`,
        explanation,
        relatedFiles: files.slice(0, 60),
        tags: [folder],
      });
      folderMemories.push(memory);
    } catch (err) {
      console.error(`[architecture] folder summary failed for /${folder}:`, err.message);
    }
  }

  return { architectureMemory: archMemory, folderMemories };
}

module.exports = { generateArchitectureMemories };
