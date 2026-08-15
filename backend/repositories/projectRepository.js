const Project = require('../models/Project');
const Repository = require('../models/Repository');

async function createProject({ ownerId, name, description }) {
  return Project.create({ owner: ownerId, name, description });
}

async function findProjectsByOwner(ownerId, { page = 1, limit = 20 } = {}) {
  const skip = (page - 1) * limit;
  const [projects, total] = await Promise.all([
    Project.find({ owner: ownerId, isArchived: false })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Project.countDocuments({ owner: ownerId, isArchived: false }),
  ]);
  return { projects, total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function findProjectById(projectId, ownerId) {
  return Project.findOne({ _id: projectId, owner: ownerId });
}

async function updateProjectStatus(projectId, status, errorMessage = null) {
  return Project.findByIdAndUpdate(
    projectId,
    { status, errorMessage },
    { new: true }
  );
}

async function deleteProject(projectId, ownerId) {
  const project = await Project.findOneAndDelete({ _id: projectId, owner: ownerId });
  if (project) {
    await Repository.deleteOne({ project: project._id });
  }
  return project;
}

async function upsertRepository(projectId, repoData) {
  return Repository.findOneAndUpdate(
    { project: projectId },
    { $set: { ...repoData, project: projectId } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function findRepositoryByProject(projectId) {
  return Repository.findOne({ project: projectId });
}

module.exports = {
  createProject,
  findProjectsByOwner,
  findProjectById,
  updateProjectStatus,
  deleteProject,
  upsertRepository,
  findRepositoryByProject,
};
