# Prompt Engineering Decisions

## 1. System Prompt — Persona + Constraints

**Decision:** Give the LLM a named persona ("Aria") with concrete behavioral constraints, not just a generic "you are a helpful assistant."

**Why it works:** Named personas anchor tone consistently. Adding explicit rules ("max 3 recommendations", "under 200 words", "ask exactly ONE clarifying question") stops the model from rambling or hedging. Without these, LLMs often produce over-qualified, wishy-washy travel advice.

---

## 2. Chain of Thought (CoT) for Destination Recommendations

**Decision:** When the user's message matches recommendation-intent keywords (recommend, suggest, where should I go, etc.), a `<think>` block is appended to the user turn before the LLM call.

```
<think>
Step 1 — What travel style and budget has the user stated or implied?
Step 2 — What season/month are they travelling?
Step 3 — Which climate zones or regions match their preferences?
Step 4 — Which specific destinations fit their interests and constraints?
Step 5 — Rank the top 2-3 options with a one-line reason for each.
</think>
```

**Why it works:** Without CoT, LLMs jump to popular defaults ("Paris! Bali! New York!") without reasoning through the user's specific context. The explicit steps force the model to surface relevant context from the conversation before committing to an answer. This is especially important for personalisation — the model must check Step 1 before it can answer Step 4.

---

## 3. Manual Tool Calling via Text Patterns

**Decision:** Instead of using a framework's tool-calling abstraction, tool calls are text markers that the LLM outputs in its response:
```
[TOOL: weather, {"city": "Barcelona"}]
```
The `chain.js` loop detects this with a regex, calls the real API, and re-prompts the LLM with `[TOOL_RESULT: ...]`.

**Why it works:** The LLM decides *when* to fetch data based on the system prompt's instructions ("use the weather tool when the user asks about specific destination weather"). This is the decision logic — baked into the prompt, not hardcoded. A framework like LangChain would hide this decision in a black box; here it's fully transparent and readable.

---

## 4. Profile Extraction Without a Second API Call

**Decision:** The system prompt instructs the LLM to silently append a `[PROFILE: {...}]` JSON block to its response whenever a user preference is revealed. A regex strips this from the visible reply and merges it into the stored profile.

```js
const match = reply.match(/\[PROFILE:\s*({[\s\S]*?})\]/);
if (match) mergeProfile(sessionId, JSON.parse(match[1]));
```

**Why it works:** The naive approach is a separate LLM call for preference extraction after every turn — this adds latency and burns API quota. Embedding the extraction in the same response turn costs zero extra tokens (the model already has full context) and the regex is O(1). The profile is then injected into every subsequent system prompt, so the model always knows what the user likes.

---

## 5. ConversationSummaryBuffer Pattern (manual)

**Decision:** Keep the last 15 message pairs verbatim in `messages[]`. When history exceeds 20 pairs, make one summarisation call to compress the older half, then trim the in-memory array.

**Why it works:** Sending the full history to the LLM grows linearly with conversation length, blowing the context window and increasing cost. Summarisation compresses old context into ~200 tokens. The system prompt injects the summary as a labelled block so the LLM knows it's historical context, not a recent message. This is the LangChain `ConversationSummaryBufferMemory` pattern, implemented manually so it's fully visible.

---

## 6. Error Recovery

**Decision:** After every LLM response, check two failure signals: response length < 40 chars, or presence of hedging phrases (`i don't know`, `i'm not sure`, `i cannot provide`). On detection, send a single retry prompt:

```
"Your response was too vague. Give a specific, helpful answer.
If you need more information, ask exactly one clarifying question."
```

**Why it works:** LLMs sometimes refuse to answer travel questions (e.g., "I don't have real-time data") when they should either use a tool or give general advice. The retry prompt is assertive without being aggressive, and the "exactly one clarifying question" escape valve means the model can still ask for more info rather than hallucinating.

---

## 7. External Data Blending Decision Logic

**Decision:** The system prompt explicitly defines *when* to use each tool:
- Weather tool: user mentions a specific city + asks about weather, packing for climate, or best time to visit
- Country tool: user asks about currency, language, visa, safety, or country facts

**Why it works:** Without explicit guidance, the LLM either never uses tools (relies on training data, which may be outdated) or uses them for everything (wasting latency). The rules are specific enough to trigger reliably but broad enough to cover natural variations in how users phrase questions.

---

## External APIs Used

| API | Cost | Auth |
|---|---|---|
| Groq (llama-3.3-70b-versatile) | Free tier | API key |
| Open-Meteo (weather forecast) | Free, unlimited | None |
| RestCountries (country info) | Free, unlimited | None |
| Nominatim/OSM (geocoding) | Free, rate-limited | None |
