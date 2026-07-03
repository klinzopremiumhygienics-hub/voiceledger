import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTranscribeRouter } from "./routes/transcribe.js";
import { buildCategorizeRouter } from "./routes/categorize.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");

export function createApp({
  getGeminiApiKey = () => process.env.GEMINI_API_KEY,
  getGroqApiKey = () => process.env.GROQ_API_KEY,
  fetchImpl = fetch,
} = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

  app.use("/api/transcribe", buildTranscribeRouter({ getGeminiApiKey, fetchImpl }));
  app.use("/api/categorize", buildCategorizeRouter({ getGeminiApiKey, getGroqApiKey, fetchImpl }));

  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiApiKey()),
      groqConfigured: Boolean(getGroqApiKey()),
    });
  });

  app.use(express.static(PUBLIC_DIR));

  return app;
}

if (process.env.NODE_ENV !== "test") {
  const app = createApp();
  const port = process.env.PORT || 8787;
  app.listen(port, () => {
    console.log(`VoiceLedger server running on http://localhost:${port}`);
    if (!process.env.GEMINI_API_KEY) {
      console.warn("WARNING: GEMINI_API_KEY is not set. Copy .env.example to .env and fill it in.");
    }
  });
}
