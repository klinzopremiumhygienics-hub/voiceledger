import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../server.js";

const VALID_CATEGORIZATION = {
  column: "Expense",
  subType: "Operating Expense",
  operatingCategory: "Transport",
  amount: 150,
  date: "2026-07-03",
  description: "Auto fare",
  isCommissionNegative: null,
};

function fakeFetchAlwaysGeminiSuccess() {
  return async (url) => {
    if (url.includes("generateContent")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(VALID_CATEGORIZATION) }] } }],
        }),
        text: async () => "",
      };
    }
    throw new Error("unexpected fetch: " + url);
  };
}

test("GET /api/health reports key configuration status", async () => {
  const app = createApp({
    getGeminiApiKey: () => "present",
    getGroqApiKey: () => undefined,
  });
  const res = await request(app).get("/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.geminiConfigured, true);
  assert.equal(res.body.groqConfigured, false);
});

test("POST /api/categorize rejects missing text", async () => {
  const app = createApp({ getGeminiApiKey: () => "key", getGroqApiKey: () => "key" });
  const res = await request(app).post("/api/categorize").send({ language: "en" });
  assert.equal(res.status, 400);
});

test("POST /api/categorize rejects invalid language", async () => {
  const app = createApp({ getGeminiApiKey: () => "key", getGroqApiKey: () => "key" });
  const res = await request(app).post("/api/categorize").send({ text: "sold rice", language: "fr" });
  assert.equal(res.status, 400);
});

test("POST /api/categorize returns 500 when server has no Gemini key configured", async () => {
  const app = createApp({ getGeminiApiKey: () => undefined, getGroqApiKey: () => undefined });
  const res = await request(app).post("/api/categorize").send({ text: "sold rice", language: "en" });
  assert.equal(res.status, 500);
});

test("POST /api/categorize returns a validated, normalized transaction on success", async () => {
  const app = createApp({
    getGeminiApiKey: () => "fake-gemini-key",
    getGroqApiKey: () => "fake-groq-key",
    fetchImpl: fakeFetchAlwaysGeminiSuccess(),
  });
  const res = await request(app)
    .post("/api/categorize")
    .send({ text: "Auto fare 150 rupees", language: "en", date: "2026-07-03" });

  assert.equal(res.status, 200);
  assert.equal(res.body.column, "Expense");
  assert.equal(res.body.operatingCategory, "Transport");
  assert.equal(res.body.provider, "gemini");
});

test("POST /api/transcribe rejects missing audio file", async () => {
  const app = createApp({ getGeminiApiKey: () => "key", getGroqApiKey: () => "key" });
  const res = await request(app).post("/api/transcribe").field("language", "en");
  assert.equal(res.status, 400);
});

test("POST /api/transcribe rejects invalid language", async () => {
  const app = createApp({ getGeminiApiKey: () => "key", getGroqApiKey: () => "key" });
  const res = await request(app)
    .post("/api/transcribe")
    .field("language", "xx")
    .attach("audio", Buffer.from("fake-audio-bytes"), { filename: "clip.webm", contentType: "audio/webm" });
  assert.equal(res.status, 400);
});

test("POST /api/transcribe returns transcription text on success", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("generateContent")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: "500 rupaye sabzi bikri" }] } }] }),
        text: async () => "",
      };
    }
    throw new Error("unexpected fetch: " + url);
  };
  const app = createApp({ getGeminiApiKey: () => "fake-key", getGroqApiKey: () => "fake-key", fetchImpl });
  const res = await request(app)
    .post("/api/transcribe")
    .field("language", "hi")
    .attach("audio", Buffer.from("fake-audio-bytes"), { filename: "clip.webm", contentType: "audio/webm" });
  assert.equal(res.status, 200);
  assert.equal(res.body.text, "500 rupaye sabzi bikri");
});
