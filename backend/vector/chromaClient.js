const { ChromaClient } = require('chromadb');
const { chroma } = require('../config/env');

let collectionPromise = null;
const client = new ChromaClient({ path: chroma.url });

/**
 * Lazily gets (or creates) the single shared collection. All memories across all
 * projects live here, filtered by the `projectId` metadata field at query time -
 * simpler ops than a collection-per-project, and Chroma's `where` filter makes the
 * per-project isolation cheap.
 */
function getCollection() {
  if (!collectionPromise) {
    collectionPromise = client.getOrCreateCollection({ name: chroma.collectionName });
  }
  return collectionPromise;
}

/**
 * Upserts one memory's embedding.
 * id: string (Memory._id), embedding: number[], metadata: plain object, document: the source text
 */
async function upsertMemory({ id, embedding, metadata, document }) {
  const collection = await getCollection();
  await collection.upsert({
    ids: [id],
    embeddings: [embedding],
    metadatas: [metadata],
    documents: [document],
  });
}

/**
 * Queries the collection for the nearest memories to `embedding`, scoped to a project.
 * Returns [{ id, document, metadata, distance }], nearest first.
 */
async function queryMemories({ embedding, projectId, topK = 6 }) {
  const collection = await getCollection();
  const result = await collection.query({
    queryEmbeddings: [embedding],
    nResults: topK,
    where: { projectId: String(projectId) },
  });

  const ids = result.ids?.[0] || [];
  const documents = result.documents?.[0] || [];
  const metadatas = result.metadatas?.[0] || [];
  const distances = result.distances?.[0] || [];

  return ids.map((id, i) => ({
    id,
    document: documents[i],
    metadata: metadatas[i],
    distance: distances[i],
  }));
}

async function deleteMemory(id) {
  const collection = await getCollection();
  await collection.delete({ ids: [id] });
}

async function deleteMemoriesByProject(projectId) {
  const collection = await getCollection();
  await collection.delete({ where: { projectId: String(projectId) } });
}

module.exports = { upsertMemory, queryMemories, deleteMemory, deleteMemoriesByProject };
