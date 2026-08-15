const Memory = require('../models/Memory');

const DEFAULT_IMPORTANCE_THRESHOLD = 0.4;

/**
 * Returns memories ordered chronologically as timeline events. Architecture/folder
 * memories (no fixed date) are anchored to the project's earliest commit memory
 * date so they render at the start of the timeline rather than being excluded.
 */
async function getTimeline(projectId, { minImportance = DEFAULT_IMPORTANCE_THRESHOLD } = {}) {
  const memories = await Memory.find({ project: projectId, importanceScore: { $gte: minImportance } })
    .populate('relatedCommits', 'sha message htmlUrl committedAt')
    .sort({ createdAt: 1 })
    .lean();

  const commitMemories = memories.filter((m) => m.type === 'commit');
  const repoMemories = memories.filter((m) => m.type !== 'commit');

  const earliestDate =
    commitMemories.length > 0
      ? commitMemories.reduce((earliest, m) => {
          const d = m.relatedCommits?.[0]?.committedAt;
          return d && (!earliest || new Date(d) < new Date(earliest)) ? d : earliest;
        }, null)
      : new Date();

  const events = [
    ...repoMemories.map((m) => ({
      id: m._id,
      type: m.type,
      title: m.summary,
      description: m.explanation,
      date: earliestDate,
      tags: m.tags,
      importanceScore: m.importanceScore,
      relatedCommits: [],
    })),
    ...commitMemories.map((m) => ({
      id: m._id,
      type: m.type,
      title: m.summary,
      description: m.explanation,
      date: m.relatedCommits?.[0]?.committedAt || m.createdAt,
      tags: m.tags,
      importanceScore: m.importanceScore,
      relatedCommits: m.relatedCommits.map((c) => ({ sha: c.sha, htmlUrl: c.htmlUrl })),
    })),
  ];

  events.sort((a, b) => new Date(a.date) - new Date(b.date));
  return events;
}

module.exports = { getTimeline };
