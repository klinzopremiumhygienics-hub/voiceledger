import test from "node:test";
import assert from "node:assert/strict";
import {
  transcribeAudioWithGemini,
  categorizeTextWithGemini,
  GeminiRateLimitError,
  GeminiRequestError,
} from "../lib/geminiClient.js";

function fakeFetch(status, jsonBody) {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => jsonBody,
    text: async () => JSON.stringify(jsonBody),
  });
}

test("transcribeAudioWithGemini returns trimmed text on success", async () => {
  const fetchImpl = fakeFetch(200, {
    candidates: [{ content: { parts: [{ text: "  ₹500 sold to Ramesh  " }] } }],
  });
  const text = await transcribeAudioWithGemini({
    audioBuffer: Buffer.from("fake-audio"),
    mimeType: "audio/webm",
    languageCode: "kn",
    apiKey: "fake-key",
    fetchImpl,
  });
  assert.equal(text, "₹500 sold to Ramesh");
});

test("transcribeAudioWithGemini throws GeminiRateLimitError on 429", async () => {
  const fetchImpl = fakeFetch(429, { error: "rate limited" });
  await assert.rejects(
    () =>
      transcribeAudioWithGemini({
        audioBuffer: Buffer.from("x"),
        mimeType: "audio/webm",
        languageCode: "en",
        apiKey: "fake-key",
        fetchImpl,
      }),
    GeminiRateLimitError
  );
});

test("transcribeAudioWithGemini throws GeminiRequestError with no API key", async () => {
  await assert.rejects(
    () =>
      transcribeAudioWithGemini({
        audioBuffer: Buffer.from("x"),
        mimeType: "audio/webm",
        languageCode: "en",
        apiKey: undefined,
        fetchImpl: fakeFetch(200, {}),
      }),
    GeminiRequestError
  );
});

test("transcribeAudioWithGemini throws when response has no text", async () => {
  const fetchImpl = fakeFetch(200, { candidates: [] });
  await assert.rejects(() =>
    transcribeAudioWithGemini({
      audioBuffer: Buffer.from("x"),
      mimeType: "audio/webm",
      languageCode: "en",
      apiKey: "fake-key",
      fetchImpl,
    })
  );
});

test("categorizeTextWithGemini parses and validates a well-formed response", async () => {
  const fetchImpl = fakeFetch(200, {
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({
                column: "Expense",
                subType: "Raw Materials / COGS",
                operatingCategory: null,
                amount: 1200,
                date: "2026-07-03",
                description: "Bought vegetables",
                isCommissionNegative: null,
              }),
            },
          ],
        },
      },
    ],
  });
  const result = await categorizeTextWithGemini({
    text: "Kharch vegetables 1200 rupees",
    languageSpoken: "hi",
    referenceDate: "2026-07-03",
    apiKey: "fake-key",
    fetchImpl,
  });
  assert.equal(result.column, "Expense");
  assert.equal(result.subType, "Raw Materials / COGS");
  assert.equal(result.amount, 1200);
});

test("categorizeTextWithGemini throws GeminiRateLimitError on 429", async () => {
  const fetchImpl = fakeFetch(429, {});
  await assert.rejects(
    () =>
      categorizeTextWithGemini({
        text: "test",
        languageSpoken: "en",
        referenceDate: "2026-07-03",
        apiKey: "fake-key",
        fetchImpl,
      }),
    GeminiRateLimitError
  );
});

test("categorizeTextWithGemini surfaces validation errors for malformed model output", async () => {
  const fetchImpl = fakeFetch(200, {
    candidates: [{ content: { parts: [{ text: '{"column":"NotAColumn","amount":5}' }] } }],
  });
  await assert.rejects(() =>
    categorizeTextWithGemini({
      text: "test",
      languageSpoken: "en",
      referenceDate: "2026-07-03",
      apiKey: "fake-key",
      fetchImpl,
    })
  );
});
