'use strict';

const Groq = require('groq-sdk');
const { buildSystemPrompt, wrapWithCoT, needsCoT, SUMMARIZATION_PROMPT } = require('./prompts');
const { callTool } = require('./tools');
const {
  addToHistory, getRecentHistory, maybeSummarize,
  loadSummary, loadProfile, mergeProfile
} = require('./memory');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// Matches: [TOOL: weather, {"city": "Barcelona"}]
const TOOL_PATTERN = /\[TOOL:\s*(\w+),\s*(\{[\s\S]*?\})\]/;
// Matches: [PROFILE: {"budget": "medium"}]
const PROFILE_PATTERN = /\[PROFILE:\s*(\{[\s\S]*?\})\]/;
// Detect unhelpful / vague responses
const VAGUE_PATTERN = /\b(i don't know|i'm not sure|i cannot provide|i am unable|i don't have (specific|real-time|current))\b/i;

async function callLLM(messages) {
  const response = await groq.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages,
    temperature: 0.7,
    max_tokens: 900
  });
  return response.choices[0].message.content;
}

async function chat(sessionId, userMessage) {
  const toolsUsed = [];

  // Summarize old history if it's getting long
  await maybeSummarize(sessionId, groq, SUMMARIZATION_PROMPT);

  const profile = loadProfile(sessionId);
  const summary = loadSummary(sessionId);
  const history = getRecentHistory(sessionId);

  // Chain-of-thought injection for recommendation queries
  const processedMessage = needsCoT(userMessage) ? wrapWithCoT(userMessage) : userMessage;

  let messages = [
    { role: 'system', content: buildSystemPrompt(profile, summary) },
    ...history,
    { role: 'user', content: processedMessage }
  ];

  let reply = await callLLM(messages);

  // --- Tool-calling loop (max 2 rounds to prevent runaway) ---
  for (let round = 0; round < 2; round++) {
    const toolMatch = reply.match(TOOL_PATTERN);
    if (!toolMatch) break;

    const [fullMatch, toolName, argsJson] = toolMatch;
    let toolResult;

    try {
      const args = JSON.parse(argsJson);
      toolResult = await callTool(toolName, args);
      toolsUsed.push(`${toolName}:${args.city || args.name}`);
    } catch (err) {
      toolResult = { error: `Could not fetch ${toolName} data: ${err.message}` };
    }

    // Append the tool call + result and re-prompt
    messages = [
      ...messages,
      { role: 'assistant', content: reply },
      {
        role: 'user',
        content: `[TOOL_RESULT: ${toolName}]\n${JSON.stringify(toolResult, null, 2)}\n\nNow answer the user's original question using this real data. Be specific and helpful.`
      }
    ];

    reply = await callLLM(messages);
  }

  // --- Error recovery: retry once if response is vague or too short ---
  if (reply.trim().length < 40 || VAGUE_PATTERN.test(reply)) {
    messages = [
      ...messages,
      { role: 'assistant', content: reply },
      {
        role: 'user',
        content: 'Your response was too vague or incomplete. Please give a specific, helpful answer. If you genuinely need more information from the user, ask exactly one clarifying question.'
      }
    ];
    reply = await callLLM(messages);
  }

  // --- Extract profile updates (silent, no extra API call) ---
  let updatedProfile = profile;
  const profileMatch = reply.match(PROFILE_PATTERN);
  if (profileMatch) {
    try {
      const updates = JSON.parse(profileMatch[1]);
      updatedProfile = mergeProfile(sessionId, updates);
    } catch {
      // Malformed JSON in profile block — ignore silently
    }
  }

  // --- Strip internal markers from the reply shown to the user ---
  const cleanReply = reply
    .replace(TOOL_PATTERN, '')
    .replace(PROFILE_PATTERN, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Save turn to rolling history
  addToHistory(sessionId, userMessage, cleanReply);

  return { reply: cleanReply, toolsUsed, profile: updatedProfile };
}

module.exports = { chat };
