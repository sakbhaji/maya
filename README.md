# Guruji Travel — AI Command Center & Luxury Supabase Dashboard

A simple, ultra-luxury dark obsidian + emerald AI Assistant & Analytics Dashboard built for **Guruji Travel (Canada)** — covering Canada-to-India & international flights, visa services, hotels, holiday packages, and Facebook/WhatsApp lead tracking.

## Architecture Highlights
- **Strict Supabase-Only AI Guardrail:** Guruji AI uses your **Meta AI API key** (`Llama-4-Maverick-17B-128E-Instruct-FP8` or any OpenAI-compatible Llama model) with tool-calling strictly restricted to reading and writing your Supabase `bookings` and `leads` tables. No Facebook/WhatsApp webhooks needed.
- **Friendly English & Hinglish Chat:** Clients can talk directly to their Supabase data, check revenue/visas/leads, add bookings, or update statuses naturally.
- **Luxury Analytics Dashboard:** Live CAD revenue & profit trends, service mix donut chart, Facebook vs WhatsApp channel chart, and full searchable CRUD tables.
- **Hostinger Cloud Startup Ready:** Single unified Express + React (Vite) app — runs on one Node.js process with zero CORS issues and all API keys kept safely on the server.

## 1. Local Setup (Test in 2 Minutes)

```bash
cd guruji-travel-ai
cp .env.example .env
npm install
npm run dev
```
Open **http://localhost:5173** in your browser.
> Note: Even before you add keys to `.env`, the app runs in **Demo Preview Mode** so you can inspect the full UI, charts, and chat immediately!

## 2. Connect Your Supabase & Meta AI Key

1. Open your **Supabase Dashboard → SQL Editor**.
2. Paste and run the entire contents of `supabase/schema.sql`.
3. Edit `.env` and fill in:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `META_AI_API_KEY`
   - `META_AI_BASE_URL` (default: `https://api.llama.com/compat/v1`)
   - `META_AI_MODEL` (default: `Llama-4-Maverick-17B-128E-Instruct-FP8`)
4. Restart the server (`npm run dev` or `npm run build && npm start`).

## 3. Deploy to Hostinger Cloud Startup Plan

1. In **Hostinger hPanel**, open **Websites → Add Website → Node.js Web App** (available on Cloud Startup plans).
2. Upload this project (via Git or uploading `guruji-travel-ai.zip` without `node_modules`).
3. Configure in hPanel:
   - **Node.js Version:** 20.x or 22.x
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Environment Variables:** Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `META_AI_API_KEY`, `META_AI_BASE_URL`, `META_AI_MODEL` in hPanel's Environment Variables section.
4. Click **Deploy** — Express automatically serves the built luxury frontend (`dist/`) and `/api/*` endpoints from the same domain!
