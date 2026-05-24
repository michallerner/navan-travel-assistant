'use strict';

const fs = require('fs');
const path = require('path');

const PROFILES_DIR = path.join(__dirname, '../../data/profiles');
const SUMMARIES_DIR = path.join(__dirname, '../../data/summaries');
const ROLLING_WINDOW = 15;
const SUMMARIZE_THRESHOLD = 20;

// In-memory session store: sessionId -> { history: [{role, content}], summarized: boolean }
const sessions = new Map();

function ensureDirs() {
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  fs.mkdirSync(SUMMARIES_DIR, { recursive: true });
}
ensureDirs();

// --- Session history ---

function getSession(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, { history: [] });
  }
  return sessions.get(sessionId);
}

function addToHistory(sessionId, userMsg, assistantMsg) {
  const session = getSession(sessionId);
  session.history.push(
    { role: 'user', content: userMsg },
    { role: 'assistant', content: assistantMsg }
  );
}

function getRecentHistory(sessionId) {
  const session = getSession(sessionId);
  // Return last ROLLING_WINDOW pairs (each pair = 2 entries)
  return session.history.slice(-(ROLLING_WINDOW * 2));
}

function shouldSummarize(sessionId) {
  const session = getSession(sessionId);
  return session.history.length > SUMMARIZE_THRESHOLD * 2;
}

// --- Summarization ---

async function maybeSummarize(sessionId, groq, SUMMARIZATION_PROMPT) {
  if (!shouldSummarize(sessionId)) return;

  const session = getSession(sessionId);
  const olderMessages = session.history.slice(0, -(ROLLING_WINDOW * 2));

  const existing = loadSummary(sessionId);
  const context = existing
    ? `Previous summary: ${existing}\n\nNew messages to incorporate:\n${JSON.stringify(olderMessages)}`
    : JSON.stringify(olderMessages);

  const response = await groq.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [
      { role: 'system', content: SUMMARIZATION_PROMPT },
      { role: 'user', content: context }
    ],
    temperature: 0.3,
    max_tokens: 250
  });

  const newSummary = response.choices[0].message.content.trim();
  saveSummary(sessionId, newSummary);

  // Trim in-memory history to only recent messages
  session.history = session.history.slice(-(ROLLING_WINDOW * 2));
}

function saveSummary(sessionId, text) {
  fs.writeFileSync(path.join(SUMMARIES_DIR, `${sessionId}.txt`), text, 'utf8');
}

function loadSummary(sessionId) {
  const file = path.join(SUMMARIES_DIR, `${sessionId}.txt`);
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

// --- User profile ---

function loadProfile(sessionId) {
  const file = path.join(PROFILES_DIR, `${sessionId}.json`);
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

function mergeProfile(sessionId, updates) {
  const profile = loadProfile(sessionId);

  for (const [key, value] of Object.entries(updates)) {
    if (Array.isArray(value) && Array.isArray(profile[key])) {
      profile[key] = [...new Set([...profile[key], ...value])];
    } else {
      profile[key] = value;
    }
  }

  fs.writeFileSync(path.join(PROFILES_DIR, `${sessionId}.json`), JSON.stringify(profile, null, 2));
  return profile;
}

// --- Reset ---

function resetSession(sessionId) {
  sessions.delete(sessionId);
  const profileFile = path.join(PROFILES_DIR, `${sessionId}.json`);
  const summaryFile = path.join(SUMMARIES_DIR, `${sessionId}.txt`);
  try { fs.unlinkSync(profileFile); } catch {}
  try { fs.unlinkSync(summaryFile); } catch {}
}

// --- History export (for /api/history) ---

function getSessionInfo(sessionId) {
  return {
    summary: loadSummary(sessionId),
    recentMessages: getRecentHistory(sessionId),
    totalMessages: getSession(sessionId).history.length
  };
}

module.exports = {
  addToHistory,
  getRecentHistory,
  maybeSummarize,
  loadSummary,
  loadProfile,
  mergeProfile,
  resetSession,
  getSessionInfo
};
