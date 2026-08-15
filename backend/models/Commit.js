const mongoose = require('mongoose');

const fileChangeSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    status: {
      type: String,
      enum: ['added', 'modified', 'removed', 'renamed', 'copied', 'changed', 'unchanged'],
      default: 'modified',
    },
    additions: { type: Number, default: 0 },
    deletions: { type: Number, default: 0 },
    patch: { type: String, default: '' }, // truncated diff, used as LLM input then kept for display
  },
  { _id: false }
);

const commitSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    repository: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repository',
      required: true,
    },

    sha: { type: String, required: true },
    message: { type: String, required: true },
    htmlUrl: { type: String },

    author: {
      name: { type: String },
      email: { type: String },
      githubUsername: { type: String, default: null },
    },
    committedAt: { type: Date, required: true },

    filesChanged: { type: [fileChangeSchema], default: [] },
    stats: {
      additions: { type: Number, default: 0 },
      deletions: { type: Number, default: 0 },
      changedFiles: { type: Number, default: 0 },
    },

    analysisStatus: {
      type: String,
      enum: ['pending', 'analyzing', 'analyzed', 'failed', 'skipped'],
      default: 'pending',
      index: true,
    },
    analysisError: { type: String, default: null },

    aiAnalysis: {
      explanation: { type: String, default: '' }, // plain-language summary of what changed
      reason: { type: String, default: '' }, // why it likely changed
      impact: { type: String, default: '' }, // what this affects downstream
      relatedModules: { type: [String], default: [] },
      risks: { type: [String], default: [] },
      model: { type: String, default: null },
      generatedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

commitSchema.index({ repository: 1, sha: 1 }, { unique: true });
commitSchema.index({ project: 1, committedAt: -1 });
commitSchema.index({ analysisStatus: 1 }); // operational: find stuck/failed commits across projects

module.exports = mongoose.model('Commit', commitSchema);
