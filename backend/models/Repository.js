const mongoose = require('mongoose');

const treeEntrySchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    type: { type: String, enum: ['blob', 'tree'], required: true },
    size: { type: Number, default: 0 },
    sha: { type: String },
  },
  { _id: false }
);

const repositorySchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      unique: true,
      index: true,
    },
    githubId: { type: Number, required: true, index: true },
    owner: { type: String, required: true }, // e.g. "vercel"
    name: { type: String, required: true }, // e.g. "next.js"
    fullName: { type: String, required: true }, // "vercel/next.js"
    htmlUrl: { type: String, required: true },
    defaultBranch: { type: String, default: 'main' },
    isPrivate: { type: Boolean, default: false },
    description: { type: String, default: '' },
    stars: { type: Number, default: 0 },

    languages: {
      // { "JavaScript": 82000, "CSS": 12000 } - bytes per language, from GitHub's languages API
      type: Map,
      of: Number,
      default: {},
    },

    fileTree: {
      type: [treeEntrySchema],
      default: [],
      // Capped at ~5000 entries at ingestion time to stay well under Mongo's 16MB doc limit.
      // Production note: for very large monorepos, move this to its own collection
      // (one doc per file) or object storage, keyed by repository + commit sha.
    },
    fileTreeTruncated: { type: Boolean, default: false },

    readmeContent: { type: String, default: '' }, // truncated to a few KB at ingestion

    lastCommitSha: { type: String, default: null },
    syncStatus: {
      type: String,
      enum: ['pending', 'syncing', 'synced', 'failed'],
      default: 'pending',
    },
    syncError: { type: String, default: null },
    lastSyncedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Repository', repositorySchema);
