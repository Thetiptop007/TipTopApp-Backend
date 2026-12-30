const express = require('express');
const router = express.Router();
const aiController = require('../controllers/ai.controller');
const authMiddleware = require('../middlewares/auth');

router.post(
  '/complete',
  authMiddleware.protect('admin'),
  authMiddleware.restrictTo('admin'),
  aiController.complete
);

module.exports = router;
