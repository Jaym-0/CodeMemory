const documentationService = require('../services/documentationService');
const { success } = require('../utils/apiResponse');

async function list(req, res, next) {
  try {
    const docs = await documentationService.listDocs(req.user.id, req.params.projectId);
    return success(res, 200, { docs });
  } catch (err) {
    return next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const doc = await documentationService.getDoc(req.user.id, req.params.projectId, req.params.docId);
    return success(res, 200, { doc });
  } catch (err) {
    return next(err);
  }
}

async function generateReadme(req, res, next) {
  try {
    const doc = await documentationService.generateReadme(req.user.id, req.params.projectId);
    return success(res, 201, { doc });
  } catch (err) {
    return next(err);
  }
}

async function generateFolderDoc(req, res, next) {
  try {
    const { folderPath } = req.body;
    if (!folderPath) return next(Object.assign(new Error('folderPath is required.'), { statusCode: 422 }));
    const doc = await documentationService.generateFolderDoc(req.user.id, req.params.projectId, folderPath);
    return success(res, 201, { doc });
  } catch (err) {
    return next(err);
  }
}

async function generateFileDoc(req, res, next) {
  try {
    const { filePath } = req.body;
    if (!filePath) return next(Object.assign(new Error('filePath is required.'), { statusCode: 422 }));
    const doc = await documentationService.generateFileDoc(req.user.id, req.params.projectId, filePath);
    return success(res, 201, { doc });
  } catch (err) {
    return next(err);
  }
}

module.exports = { list, getOne, generateReadme, generateFolderDoc, generateFileDoc };
