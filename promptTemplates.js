// Shared prompt text used by both the Gemini and Groq categorization calls,
// so both models are held to the exact same output contract.

export const CATEGORIZATION_SYSTEM_PROMPT = `You are a bookkeeping classifier for a single small business owner (e.g. a stall or shop owner). You will be given one transcribed voice note describing a single financial transaction, possibly in Kannada, Telugu, Hindi, or English (or code-switched between English and a regional language).

Classify it into EXACTLY one of these columns:
- "Income": any sales/revenue received.
- "Commission": commission earned or paid (kept separate from Income).
- "Expense": any expense. Every Expense MUST also get one subType:
  - "Raw Materials / COGS"
  - "Taxes"
  - "Operating Expense"

If subType is "Operating Expense", also set operatingCategory to the single best fit from: "Rent", "Utilities", "Transport", "Marketing", "Labor", "Misc".

Also extract:
- amount: the numeric amount mentioned, as a plain number (no currency symbols, no commas).
- date: an ISO date (YYYY-MM-DD). If a relative date like "today", "yesterday" is mentioned, resolve it against the provided reference date. If no date is mentioned at all, use the reference date.
- description: a short (under 8 words) plain-language description of the transaction, written in English regardless of the input language.
- isCommissionNegative: true only if this is commission PAID OUT (an expense-like commission), false if commission EARNED/RECEIVED. Omit this field entirely unless column is "Commission".

Respond with ONLY a single raw JSON object, no markdown fences, no commentary, matching exactly this shape:
{
  "column": "Income" | "Commission" | "Expense",
  "subType": "Raw Materials / COGS" | "Taxes" | "Operating Expense" | null,
  "operatingCategory": "Rent" | "Utilities" | "Transport" | "Marketing" | "Labor" | "Misc" | null,
  "amount": number,
  "date": "YYYY-MM-DD",
  "description": string,
  "isCommissionNegative": boolean | null
}

If you are not confident about a field, make the single most reasonable guess — never leave amount as 0 unless the text truly mentions no number, and never omit a field.`;

export function buildCategorizationUserPrompt({ text, languageSpoken, referenceDate }) {
  return `Reference date (today): ${referenceDate}
Language spoken: ${languageSpoken}
Transcribed transaction text: """${text}"""

Return only the JSON object described in the system instructions.`;
}

// Extracts a JSON object from a model response that may (despite instructions)
// still be wrapped in markdown fences or have leading/trailing chatter.
export function extractJsonObject(rawText) {
  if (!rawText) throw new Error("Empty model response");
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : rawText;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("No JSON object found in model response");
  }
  const jsonSlice = candidate.slice(start, end + 1);
  return JSON.parse(jsonSlice);
}

const VALID_COLUMNS = new Set(["Income", "Commission", "Expense"]);
const VALID_SUBTYPES = new Set(["Raw Materials / COGS", "Taxes", "Operating Expense"]);
const VALID_OP_CATEGORIES = new Set(["Rent", "Utilities", "Transport", "Marketing", "Labor", "Misc"]);

// Validates and normalizes a parsed categorization object. Throws on anything
// structurally wrong so the caller can fall back to the next provider.
export function validateCategorization(obj) {
  if (!obj || typeof obj !== "object") throw new Error("Categorization result is not an object");
  if (!VALID_COLUMNS.has(obj.column)) throw new Error(`Invalid column: ${obj.column}`);

  if (obj.column === "Expense") {
    if (!VALID_SUBTYPES.has(obj.subType)) throw new Error(`Invalid subType: ${obj.subType}`);
    if (obj.subType === "Operating Expense" && !VALID_OP_CATEGORIES.has(obj.operatingCategory)) {
      throw new Error(`Invalid operatingCategory: ${obj.operatingCategory}`);
    }
  }

  const amount = Number(obj.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`Invalid amount: ${obj.amount}`);

  if (typeof obj.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(obj.date)) {
    throw new Error(`Invalid date: ${obj.date}`);
  }

  if (typeof obj.description !== "string" || obj.description.trim().length === 0) {
    throw new Error("Missing description");
  }

  return {
    column: obj.column,
    subType: obj.column === "Expense" ? obj.subType : null,
    operatingCategory:
      obj.column === "Expense" && obj.subType === "Operating Expense" ? obj.operatingCategory : null,
    amount,
    date: obj.date,
    description: obj.description.trim(),
    isCommissionNegative: obj.column === "Commission" ? Boolean(obj.isCommissionNegative) : null,
  };
}
