const MAX_FILES_PER_COMMIT = 20;
const MAX_PATCH_CHARS_PER_FILE = 2000;

/** Caps a commit's file list so LLM prompts stay bounded in size and cost. */
function truncateFilesForAnalysis(files) {
  return files.slice(0, MAX_FILES_PER_COMMIT).map((f) => ({
    ...f,
    patch:
      f.patch && f.patch.length > MAX_PATCH_CHARS_PER_FILE
        ? `${f.patch.slice(0, MAX_PATCH_CHARS_PER_FILE)}\n... [truncated]`
        : f.patch,
  }));
}

module.exports = { truncateFilesForAnalysis, MAX_FILES_PER_COMMIT, MAX_PATCH_CHARS_PER_FILE };
