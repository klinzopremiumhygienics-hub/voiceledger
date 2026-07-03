import { Router } from "express";
import multer from "multer";
import { transcribeAudioWithGemini, GeminiRateLimitError } from "../lib/geminiClient.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

const VALID_LANGUAGES = new Set(["kn", "te", "hi", "en"]);

export function buildTranscribeRouter({ getGeminiApiKey, fetchImpl = fetch }) {
  const router = Router();

  router.post("/", upload.single("audio"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Missing audio file (field name: 'audio')" });
      }
      const languageCode = req.body.language;
      if (!VALID_LANGUAGES.has(languageCode)) {
        return res.status(400).json({ error: "Missing or invalid 'language' (expected kn|te|hi|en)" });
      }

      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        return res.status(500).json({ error: "Server is missing GEMINI_API_KEY" });
      }

      const text = await transcribeAudioWithGemini({
        audioBuffer: req.file.buffer,
        mimeType: req.file.mimetype || "audio/webm",
        languageCode,
        apiKey,
        fetchImpl,
      });

      res.json({ text });
    } catch (err) {
      if (err instanceof GeminiRateLimitError) {
        return res.status(429).json({ error: "Gemini rate limit reached. Please try again shortly." });
      }
      console.error("Transcription error:", err);
      res.status(502).json({ error: "Transcription failed. Please try again." });
    }
  });

  return router;
}
