const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },

    // populated once the linked Repository finishes its first sync
    status: {
      type: String,
      enum: ['importing', 'ready', 'error'],
      default: 'importing',
    },
    errorMessage: { type: String, default: null },

    stats: {
      totalFiles: { type: Number, default: 0 },
      totalCommitsAnalyzed: { type: Number, default: 0 }, // populated in Phase 3
      totalMemories: { type: Number, default: 0 }, // populated in Phase 4
    },

    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

projectSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model('Project', projectSchema);
