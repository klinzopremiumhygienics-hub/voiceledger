import { categorizeTextWithGemini, GeminiRateLimitError } from "./geminiClient.js";
import { categorizeTextWithGroq } from "./groqClient.js";

// Returns { result, provider } where provider is "gemini" or "groq-fallback".
// Only falls back to Groq when Gemini specifically signals a rate limit (429) —
// any other Gemini failure is surfaced as-is, per the spec ("fallback if the
// Gemini free tier hits its daily rate limit").
export async function categorizeWithFallback({
  text,
  languageSpoken,
  referenceDate,
  geminiApiKey,
  groqApiKey,
  fetchImpl = fetch,
}) {
  try {
    const result = await categorizeTextWithGemini({
      text,
      languageSpoken,
      referenceDate,
      apiKey: geminiApiKey,
      fetchImpl,
    });
    return { result, provider: "gemini" };
  } catch (err) {
    if (!(err instanceof GeminiRateLimitError)) throw err;
    const result = await categorizeTextWithGroq({
      text,
      languageSpoken,
      referenceDate,
      apiKey: groqApiKey,
      fetchImpl,
    });
    return { result, provider: "groq-fallback" };
  }
}
