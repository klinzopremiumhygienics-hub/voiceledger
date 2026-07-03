import test from "node:test";
import assert from "node:assert/strict";
import { categorizeWithFallback } from "../lib/categorizeWithFallback.js";

const VALID_RESULT = {
  column: "Income",
  subType: null,
  operatingCategory: null,
  amount: 300,
  date: "2026-07-03",
  description: "Sold rice",
  isCommissionNegative: null,
};

function geminiResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
}

test("uses Gemini directly when it succeeds", async () => {
  const fetchImpl = async (url) => {
    assert.match(url, /generativelanguage\.googleapis\.com/);
    return geminiResponse(200, {
      candidates: [{ content: { parts: [{ text: JSON.stringify(VALID_RESULT) }] } }],
    });
  };
  const { result, provider } = await categorizeWithFallback({
    text: "sold rice 300",
    languageSpoken: "en",
    referenceDate: "2026-07-03",
    geminiApiKey: "g-key",
    groqApiKey: "q-key",
    fetchImpl,
  });
  assert.equal(provider, "gemini");
  assert.equal(result.amount, 300);
});

test("falls back to Groq only when Gemini returns 429", async () => {
  let callCount = 0;
  const fetchImpl = async (url) => {
    callCount += 1;
    if (url.includes("generativelanguage.googleapis.com")) {
      return geminiResponse(429, { error: "rate limited" });
    }
    if (url.includes("api.groq.com")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: JSON.stringify(VALID_RESULT) } }] }),
        text: async () => "",
      };
    }
    throw new Error("unexpected URL: " + url);
  };

  const { result, provider } = await categorizeWithFallback({
    text: "sold rice 300",
    languageSpoken: "en",
    referenceDate: "2026-07-03",
    geminiApiKey: "g-key",
    groqApiKey: "q-key",
    fetchImpl,
  });

  assert.equal(provider, "groq-fallback");
  assert.equal(result.amount, 300);
  assert.equal(callCount, 2);
});

test("does NOT fall back to Groq on non-rate-limit Gemini errors", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("generativelanguage.googleapis.com")) {
      return geminiResponse(500, { error: "server error" });
    }
    throw new Error("Groq should not have been called");
  };

  await assert.rejects(() =>
    categorizeWithFallback({
      text: "sold rice 300",
      languageSpoken: "en",
      referenceDate: "2026-07-03",
      geminiApiKey: "g-key",
      groqApiKey: "q-key",
      fetchImpl,
    })
  );
});
