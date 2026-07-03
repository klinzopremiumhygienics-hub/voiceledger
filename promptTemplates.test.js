import test from "node:test";
import assert from "node:assert/strict";
import { extractJsonObject, validateCategorization } from "../lib/promptTemplates.js";

test("extractJsonObject parses a raw JSON string", () => {
  const obj = extractJsonObject('{"column":"Income","amount":100}');
  assert.equal(obj.column, "Income");
});

test("extractJsonObject strips markdown fences", () => {
  const obj = extractJsonObject('```json\n{"column":"Income","amount":100}\n```');
  assert.equal(obj.column, "Income");
});

test("extractJsonObject strips leading/trailing chatter", () => {
  const obj = extractJsonObject('Sure, here you go: {"column":"Expense","amount":50} Hope that helps!');
  assert.equal(obj.column, "Expense");
});

test("extractJsonObject throws on empty input", () => {
  assert.throws(() => extractJsonObject(""));
});

test("extractJsonObject throws when no braces present", () => {
  assert.throws(() => extractJsonObject("no json here"));
});

test("validateCategorization accepts a well-formed Income entry", () => {
  const result = validateCategorization({
    column: "Income",
    subType: null,
    operatingCategory: null,
    amount: 500,
    date: "2026-07-03",
    description: "Sold 2kg tomatoes",
    isCommissionNegative: null,
  });
  assert.equal(result.column, "Income");
  assert.equal(result.amount, 500);
});

test("validateCategorization requires a valid subType for Expense", () => {
  assert.throws(() =>
    validateCategorization({
      column: "Expense",
      subType: "Not A Real SubType",
      amount: 100,
      date: "2026-07-03",
      description: "test",
    })
  );
});

test("validateCategorization requires operatingCategory when subType is Operating Expense", () => {
  assert.throws(() =>
    validateCategorization({
      column: "Expense",
      subType: "Operating Expense",
      operatingCategory: "NotReal",
      amount: 100,
      date: "2026-07-03",
      description: "test",
    })
  );
});

test("validateCategorization normalizes fields not relevant to the column to null", () => {
  const result = validateCategorization({
    column: "Income",
    subType: "Taxes", // should be dropped since column isn't Expense
    operatingCategory: "Rent",
    amount: 200,
    date: "2026-07-03",
    description: "Sale",
  });
  assert.equal(result.subType, null);
  assert.equal(result.operatingCategory, null);
});

test("validateCategorization rejects negative amount", () => {
  assert.throws(() =>
    validateCategorization({
      column: "Income",
      amount: -5,
      date: "2026-07-03",
      description: "test",
    })
  );
});

test("validateCategorization rejects malformed date", () => {
  assert.throws(() =>
    validateCategorization({
      column: "Income",
      amount: 5,
      date: "07/03/2026",
      description: "test",
    })
  );
});

test("validateCategorization rejects missing description", () => {
  assert.throws(() =>
    validateCategorization({
      column: "Income",
      amount: 5,
      date: "2026-07-03",
      description: "   ",
    })
  );
});
