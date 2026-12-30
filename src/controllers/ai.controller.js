const catchAsync = require('../utils/catchAsync');
const { completePrompt } = require('../services/ai.service');

exports.complete = catchAsync(async (req, res) => {
  const { prompt, system } = req.body || {};
  if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
    return res.status(400).json({ success: false, message: 'prompt is required' });
  }
  if (prompt.length > 2000) {
    return res.status(400).json({ success: false, message: 'prompt exceeds 2000 character limit' });
  }
  const result = await completePrompt(prompt, typeof system === 'string' ? system.slice(0, 1000) : undefined);
  return res.status(200).json({ status: 'success', success: true, data: result });
});
