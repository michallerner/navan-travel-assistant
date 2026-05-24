'use strict';

const express = require('express');
const { chat } = require('../assistant/chain');
const { resetSession, getSessionInfo, loadProfile } = require('../assistant/memory');

const router = express.Router();

// POST /api/chat
router.post('/chat', async (req, res) => {
  const { message, sessionId = 'default' } = req.body;

  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'message is required' });
  }

  try {
    const result = await chat(sessionId, message.trim());
    res.json({ ...result, sessionId });
  } catch (err) {
    console.error('[chat error]', err.message);
    res.status(500).json({ error: 'Something went wrong. Please try again.', detail: err.message });
  }
});

// POST /api/reset
router.post('/reset', (req, res) => {
  const { sessionId = 'default' } = req.body;
  resetSession(sessionId);
  res.json({ ok: true, sessionId });
});

// GET /api/profile
router.get('/profile', (req, res) => {
  const { sessionId = 'default' } = req.query;
  res.json(loadProfile(sessionId));
});

// GET /api/history
router.get('/history', (req, res) => {
  const { sessionId = 'default' } = req.query;
  res.json(getSessionInfo(sessionId));
});

module.exports = router;
