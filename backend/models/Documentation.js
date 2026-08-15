const mongoose = require('mongoose');

const documentationSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: ['file', 'folder', 'readme', 'architecture'],
      required: true,
    },
    targetPath: { type: String, default: null }, // null for 'readme'/'architecture'
    title: { type: String, required: true },
    content: { type: String, required: true }, // markdown
    generatedAt: { type: Date, default: Date.now },
    model: { type: String, default: null },
  },
  { timestamps: true }
);

documentationSchema.index({ project: 1, targetType: 1, targetPath: 1 }, { unique: true });

module.exports = mongoose.model('Documentation', documentationSchema);
