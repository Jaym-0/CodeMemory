const path = require('path');
const Documentation = require('../models/Documentation');
const Project = require('../models/Project');
const User = require('../models/User');
const projectRepo = require('../repositories/projectRepository');
const github = require('./githubService');
const aiService = require('./aiService');
const { decrypt } = require('../utils/encryption');
const { ai: aiConfig } = require('../config/env');

class DocumentationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const README_SYSTEM_PROMPT = `You are a senior engineer writing a professional README.md for a software project.
Use the provided repo metadata, existing README (if any), and file tree sample to write a well-structured README in Markdown: a one-line description, an Overview section, a Tech Stack section (inferred from languages/file extensions), and a Project Structure section summarizing the top-level folders. Do not invent specific setup commands, environment variables, or features you cannot infer from the given information - if install/run instructions aren't inferable, omit that section rather than guessing.`;

const FOLDER_DOC_SYSTEM_PROMPT = `You are a senior engineer writing documentation for one folder in a codebase, in Markdown.
Given the folder path and its file listing, write: a one-paragraph purpose summary, and a bulleted list of the files with a short (5-10 word) guess at each file's role based on its name. Clearly note that per-file roles are inferred from naming, not verified.`;

const FILE_DOC_SYSTEM_PROMPT = `You are a senior engineer documenting a single source file in Markdown, for a teammate who has never seen it.
Given the file path and its full content, write: a one-paragraph purpose summary, then a bulleted list of the notable exported functions/classes/components with a one-line description of each (based on the code, not invented). If the file is config/data with no functions, say so briefly instead of inventing a function list.`;

async function getDecryptedTokenForUser(userId) {
  const user = await User.findById(userId).select('+githubAccessToken');
  if (!user?.githubAccessToken) {
    throw new DocumentationError('GitHub is not connected for this user.', 428);
  }
  return decrypt(user.githubAccessToken);
}

async function assertProjectOwnership(userId, projectId) {
  const project = await Project.findOne({ _id: projectId, owner: userId });
  if (!project) throw new DocumentationError('Project not found.', 404);
  return project;
}

function currentModelName() {
  return aiConfig.provider === 'gemini' ? aiConfig.geminiModel : aiConfig.openaiModel;
}

async function saveDoc(projectId, targetType, targetPath, title, content) {
  return Documentation.findOneAndUpdate(
    { project: projectId, targetType, targetPath: targetPath || null },
    { title, content, generatedAt: new Date(), model: currentModelName() },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function generateReadme(userId, projectId) {
  await assertProjectOwnership(userId, projectId);
  const repository = await projectRepo.findRepositoryByProject(projectId);
  if (!repository) throw new DocumentationError('Repository not ready yet.', 409);

  const fileTreeSample = repository.fileTree
    .filter((e) => e.type === 'blob')
    .slice(0, 150)
    .map((e) => e.path)
    .join('\n');

  const content = await aiService.generateText(
    README_SYSTEM_PROMPT,
    `Repo: ${repository.fullName}\nLanguages: ${Object.keys(repository.languages || {}).join(', ')}\n\nExisting README:\n${repository.readmeContent || '(none)'}\n\nFile tree sample:\n${fileTreeSample}`
  );

  return saveDoc(projectId, 'readme', null, `README - ${repository.fullName}`, content);
}

async function generateFolderDoc(userId, projectId, folderPath) {
  await assertProjectOwnership(userId, projectId);
  const repository = await projectRepo.findRepositoryByProject(projectId);
  if (!repository) throw new DocumentationError('Repository not ready yet.', 409);

  const files = repository.fileTree
    .filter((e) => e.type === 'blob' && e.path.startsWith(`${folderPath}/`))
    .map((e) => e.path);

  if (files.length === 0) {
    throw new DocumentationError(`No files found under /${folderPath}.`, 404);
  }

  const content = await aiService.generateText(
    FOLDER_DOC_SYSTEM_PROMPT,
    `Folder: /${folderPath}\n\nFiles:\n${files.slice(0, 100).join('\n')}`
  );

  return saveDoc(projectId, 'folder', folderPath, `/${folderPath}`, content);
}

async function generateFileDoc(userId, projectId, filePath) {
  await assertProjectOwnership(userId, projectId);
  const repository = await projectRepo.findRepositoryByProject(projectId);
  if (!repository) throw new DocumentationError('Repository not ready yet.', 409);

  const accessToken = await getDecryptedTokenForUser(userId);
  const content = await github.fetchFileContent(
    accessToken,
    repository.owner,
    repository.name,
    filePath,
    repository.defaultBranch
  );

  const doc = await aiService.generateText(
    FILE_DOC_SYSTEM_PROMPT,
    `File: ${filePath}\n\n\`\`\`\n${content}\n\`\`\``
  );

  return saveDoc(projectId, 'file', filePath, path.posix.basename(filePath), doc);
}

async function listDocs(userId, projectId) {
  await assertProjectOwnership(userId, projectId);
  return Documentation.find({ project: projectId }).sort({ updatedAt: -1 }).lean();
}

async function getDoc(userId, projectId, docId) {
  await assertProjectOwnership(userId, projectId);
  const doc = await Documentation.findOne({ _id: docId, project: projectId }).lean();
  if (!doc) throw new DocumentationError('Documentation not found.', 404);
  return doc;
}

module.exports = {
  DocumentationError,
  generateReadme,
  generateFolderDoc,
  generateFileDoc,
  listDocs,
  getDoc,
};
