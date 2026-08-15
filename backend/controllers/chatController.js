const { body, validationResult } = require('express-validator');
const chatService = require('../services/chatService');
const { success, failure } = require('../utils/apiResponse');

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    failure(res, 422, 'Validation failed', errors.array());
    return false;
  }
  return true;
}

async function ask(req, res, next) {
  if (!handleValidation(req, res)) return;
  try {
    const { question, chatId } = req.body;
    const chat = await chatService.askQuestion(
      req.user.id,
      req.params.projectId,
      question,
      chatId || null
    );
    return success(res, 200, { chat });
  } catch (err) {
    return next(err);
  }
}

async function list(req, res, next) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const result = await chatService.listChats(req.user.id, req.params.projectId, { page, limit });
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const chat = await chatService.getChat(req.user.id, req.params.projectId, req.params.chatId);
    return success(res, 200, { chat });
  } catch (err) {
    return next(err);
  }
}

module.exports = { ask, list, getOne, validators: { ask: [body('question').trim().notEmpty()] } };
