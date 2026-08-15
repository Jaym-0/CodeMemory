const mongoose = require('mongoose');

const memorySchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },

    type: {
      type: String,
      enum: ['commit', 'file', 'folder', 'architecture', 'manual'],
      default: 'commit',
      index: true,
    },

    summary: { type: String, required: true }, // one-line, used in search result lists
    explanation: { type: String, required: true }, // fuller text, this is what gets embedded

    relatedFiles: { type: [String], default: [] },
    relatedCommits: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Commit' }],

    tags: { type: [String], default: [], index: true },

    // 0-1, used to weight retrieval / surface "important" memories in the timeline.
    // Heuristic for now (risk flags, diff size); Phase 5+ can refine with usage signals.
    importanceScore: { type: Number, default: 0.5, min: 0, max: 1 },

    // The vector itself lives in Chroma, not Mongo - this is just the join key.
    embeddingId: { type: String, required: true, unique: true },
    embeddingModel: { type: String, required: true },
    embeddedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

memorySchema.index({ project: 1, type: 1, createdAt: -1 });
memorySchema.index({ project: 1, importanceScore: -1, createdAt: -1 }); // matches listMemories' sort

module.exports = mongoose.model('Memory', memorySchema);
