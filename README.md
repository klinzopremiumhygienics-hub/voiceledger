# VoiceLedger

A single-user, voice-to-ledger bookkeeping app for a stall/shop owner. Speak a
transaction in Kannada, Telugu, Hindi, or English — it gets transcribed,
categorized, and logged. No login, no cloud database; all transaction data
lives in your browser's `localStorage`.

## How it works

1. **Home** — pick a language, tap the mic, speak, tap again to stop.
2. Your recording is sent to a small backend, which sends it to **Gemini 2.5
   Flash** (multimodal) for transcription.
3. You **confirm or edit** the transcription in a text box — nothing saves
   automatically.
4. The confirmed text is sent to **Gemini 2.5 Flash** to classify it
   (Income / Commission / Expense + sub-type) and extract amount, date, and a
   description. If Gemini's free-tier daily limit is hit, the backend
   automatically retries with **Groq (Llama 3.3 70B)**.
5. You get one more chance to review/edit every field before it's saved.
6. **Dashboard**, **Log**, and **Ledger** views work off the same locally
   stored transactions.

## Why a backend at all, if storage is local?

Your Gemini and Groq API keys must never reach the browser — anyone who
opened dev tools could steal them. The backend's only job is to hold those
two keys as server-side secrets and proxy the two API calls. It does not
store any transaction data itself.

## Setup

**Requirements:** Node.js 18+ (uses the built-in global `fetch`).

```bash
cd server
npm install
cp .env.example .env
```

Edit `server/.env` and fill in your own keys:

```
GEMINI_API_KEY=your_real_key_from_aistudio.google.com
GROQ_API_KEY=your_real_key_from_console.groq.com
```

Get a free Gemini key at https://aistudio.google.com/app/apikey (no credit
card, ~1,500 requests/day) and a free Groq key at
https://console.groq.com/keys.

> ⚠️ Never paste real API keys into chat tools, commit them to git, or put
> them in the frontend. Only `server/.env` (which is gitignored) should ever
> hold them.

Then start the server:

```bash
npm start
```

Open http://localhost:8787 on your phone or laptop (same network, or use a
tunnel like `ngrok` if you want to test on a phone while developing on a
laptop). The mic button requires HTTPS or `localhost` per browser security
rules — if you deploy this somewhere, it needs to be served over HTTPS.

## Running tests

Automated backend tests only (frontend is meant to be checked manually):

```bash
cd server
npm test
```

This runs unit tests for the categorization schema validation, the Gemini
client, the Gemini→Groq fallback logic, and integration tests for the
`/api/transcribe` and `/api/categorize` endpoints — all using a fake/injected
`fetch` so no real API calls or costs are incurred while testing.

## Project layout

```
voiceledger/
├── server/                 # Express backend (holds API keys, proxies AI calls)
│   ├── server.js
│   ├── routes/
│   │   ├── transcribe.js   # POST /api/transcribe
│   │   └── categorize.js   # POST /api/categorize
│   ├── lib/
│   │   ├── geminiClient.js
│   │   ├── groqClient.js
│   │   ├── categorizeWithFallback.js
│   │   └── promptTemplates.js
│   ├── tests/
│   └── .env.example
└── public/                 # Static frontend, served by the same Express app
    ├── index.html
    ├── css/styles.css
    └── js/app.js
```

## Notes on the numbers

- **Gross Profit** = Total Income − Raw Materials/COGS
- **Net Profit** = Gross Profit − Operating Expenses − Taxes + Net Commission
  (commission earned counts as income, commission paid counts as an expense)
- Labeled **Profit** when Net Profit ≥ 0, **Loss** when negative, for
  whatever date range is selected on the Dashboard.
