<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Hue

An AI-powered app built with the Gemini API and deployed on Vercel.

## Live Demo

[hue.vercel.app](https://vercel.com/jared-alonzos-projects/hue)

## About

Hue is an AI Studio app powered by the Gemini API. Hue is a language learning app which grades your speech with daily challenges.

## Getting Started

**Prerequisites:** Node.js 22 (see `.nvmrc`) and Docker Desktop for the local database.

1. Install dependencies
   ```bash
   npm install
   ```

2. Start the local Supabase and write `.env.development.local` for it. This file points the app at Docker and turns on a fake Gemini, so local work never touches live data or uses Gemini quota.
   ```bash
   npm run db:start
   npm run env:local
   ```

3. Run the app. The page and the `/api` functions run together on port 3000.
   ```bash
   npm run dev
   ```

Delete `.env.development.local` to run against the values in `.env.local` instead.

## Checks

```bash
npm run typecheck
npm test                 # unit tests
npm run test:db          # access rules, in the local database
npm run test:integration # two-account and sync tests against the local Supabase
npm run build && npm run check:build  # fails if a secret key, Gemini key or test data reaches the build
```

## Accounts and privacy

Hue works fully without an account. Signing in (Google or an email link) keeps scores, metrics, topics, words with their meanings and recall history in Supabase. The answer strip is saved only as word lengths and which words got away. Audio, IP addresses, names and background answers are never stored. Transcripts, quotes, written feedback and example sentences stay on the device unless the person turns on transcript sync in Profile.

The database schema and access rules live in `supabase/migrations`. Every table has row level security, so each person reaches only their own rows.

## Settings

| Name | Where | What |
|---|---|---|
| `VITE_SUPABASE_URL` | browser | The Supabase project address |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser | The publishable key (`sb_publishable_...`) |
| `SUPABASE_URL` | server | The same project address |
| `SUPABASE_SECRET_KEY` | server only | A secret key (`sb_secret_...`), for account deletion and daily limits |
| `IP_HASH_SALT` | server only | 64 hex characters (`openssl rand -hex 32`). Daily limits store a salted hash of the IP, never the IP |
| `GEMINI_API_KEY` | server only | The Gemini API key |

Only the two `VITE_` values reach the browser.

## Tech Stack

- **Framework:** React with Vite
- **Accounts and data:** Supabase
- **AI:** Google Gemini API
- **Deployment:** Vercel

## Deployment

To deploy your own instance, push the repo to GitHub, import it into [Vercel](https://vercel.com), and add the settings above to your [environment variables](https://vercel.com/jared-alonzos-projects/hue/settings/environment-variables).

## License

MIT
