import { Router } from "express";
import { categorizeWithFallback } from "../lib/categorizeWithFallback.js";

const VALID_LANGUAGES = new Set(["kn", "te", "hi", "en"]);

export function buildCategorizeRouter({ getGeminiApiKey, getGroqApiKey, fetchImpl = fetch }) {
  const router = Router();

  router.post("/", async (req, res) => {
    try {
      const { text, language, date } = req.body || {};

      if (typeof text !== "string" || text.trim().length === 0) {
        return res.status(400).json({ error: "Missing 'text' (the confirmed transcription)" });
      }
      if (!VALID_LANGUAGES.has(language)) {
        return res.status(400).json({ error: "Missing or invalid 'language' (expected kn|te|hi|en)" });
      }
      const referenceDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? date
        : new Date().toISOString().slice(0, 10);

      const geminiApiKey = getGeminiApiKey();
      const groqApiKey = getGroqApiKey();
      if (!geminiApiKey) {
        return res.status(500).json({ error: "Server is missing GEMINI_API_KEY" });
      }

      const { result, provider } = await categorizeWithFallback({
        text: text.trim(),
        languageSpoken: language,
        referenceDate,
        geminiApiKey,
        groqApiKey,
        fetchImpl,
      });

      res.json({ ...result, language, provider });
    } catch (err) {
      console.error("Categorization error:", err);
      res.status(502).json({ error: "Categorization failed. Please try again or edit manually." });
    }
  });

  return router;
}
