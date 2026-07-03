import {
  CATEGORIZATION_SYSTEM_PROMPT,
  buildCategorizationUserPrompt,
  extractJsonObject,
  validateCategorization,
} from "./promptTemplates.js";

const GROQ_MODEL = "llama-3.3-70b-versatile";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

class GroqRequestError extends Error {}

export async function categorizeTextWithGroq({ text, languageSpoken, referenceDate, apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw new GroqRequestError("Missing GROQ_API_KEY");

  const body = {
    model: GROQ_MODEL,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: CATEGORIZATION_SYSTEM_PROMPT },
      { role: "user", content: buildCategorizationUserPrompt({ text, languageSpoken, referenceDate }) },
    ],
  };

  const res = await fetchImpl(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new GroqRequestError(`Groq categorization failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.choices?.[0]?.message?.content;
  const parsed = extractJsonObject(rawText);
  return validateCategorization(parsed);
}

export { GroqRequestError };
