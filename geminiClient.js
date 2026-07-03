import {
  CATEGORIZATION_SYSTEM_PROMPT,
  buildCategorizationUserPrompt,
  extractJsonObject,
  validateCategorization,
} from "./promptTemplates.js";

const GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

class GeminiRateLimitError extends Error {}
class GeminiRequestError extends Error {}

function languageHintToName(code) {
  const map = { kn: "Kannada", te: "Telugu", hi: "Hindi", en: "English" };
  return map[code] || "English";
}

// fetchImpl is injectable so tests can run without real network access.
export async function transcribeAudioWithGemini({ audioBuffer, mimeType, languageCode, apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw new GeminiRequestError("Missing GEMINI_API_KEY");

  const languageName = languageHintToName(languageCode);
  const base64Audio = audioBuffer.toString("base64");

  const body = {
    contents: [
      {
        parts: [
          {
            text: `Transcribe this audio exactly as spoken. The speaker is most likely speaking ${languageName}, possibly code-switching with English. Return ONLY the transcription text, in the original language/script it was spoken in — no translation, no commentary, no quotation marks.`,
          },
          { inline_data: { mime_type: mimeType, data: base64Audio } },
        ],
      },
    ],
    generationConfig: { temperature: 0.1 },
  };

  const res = await fetchImpl(`${GEMINI_BASE}/${GEMINI_MODEL}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (res.status === 429) throw new GeminiRateLimitError("Gemini rate limit hit");
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new GeminiRequestError(`Gemini transcription failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  if (!text) throw new GeminiRequestError("Gemini returned no transcription text");
  return text;
}

export async function categorizeTextWithGemini({ text, languageSpoken, referenceDate, apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw new GeminiRequestError("Missing GEMINI_API_KEY");

  const body = {
    system_instruction: { parts: [{ text: CATEGORIZATION_SYSTEM_PROMPT }] },
    contents: [
      { parts: [{ text: buildCategorizationUserPrompt({ text, languageSpoken, referenceDate }) }] },
    ],
    generationConfig: { temperature: 0, response_mime_type: "application/json" },
  };

  const res = await fetchImpl(`${GEMINI_BASE}/${GEMINI_MODEL}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (res.status === 429) throw new GeminiRateLimitError("Gemini rate limit hit");
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new GeminiRequestError(`Gemini categorization failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("");
  const parsed = extractJsonObject(rawText);
  return validateCategorization(parsed);
}

export { GeminiRateLimitError, GeminiRequestError };
