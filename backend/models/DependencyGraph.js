const mongoose = require('mongoose');

const nodeSchema = new mongoose.Schema(
  { path: { type: String, required: true } },
  { _id: false }
);

const edgeSchema = new mongoose.Schema(
  {
    from: { type: String, required: true },
    to: { type: String, required: true },
  },
  { _id: false }
);

const dependencyGraphSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      unique: true,
      index: true,
    },
    nodes: { type: [nodeSchema], default: [] },
    edges: { type: [edgeSchema], default: [] },
    status: {
      type: String,
      enum: ['pending', 'building', 'ready', 'failed'],
      default: 'pending',
    },
    error: { type: String, default: null },
    filesScanned: { type: Number, default: 0 },
    truncated: { type: Boolean, default: false },
    generatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('DependencyGraph', dependencyGraphSchema);
