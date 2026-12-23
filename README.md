# Hue

Hue is for people getting back a language they used to speak: the one from home, from school, or from a few years abroad. You answer a short spoken question, and Hue shows what came back, which words got away, and how your speaking changes over time.

Try it at [hue-teal.vercel.app](https://hue-teal.vercel.app).

## How it works

1. **Pick a language and a stage.** The stage (Fragments, Understanding or Rusty) sets how hard the questions are and how the feedback is pitched.
2. **Answer out loud.** You get a question in English and in your language, and you answer for as long as you like. The recording goes to Gemini once to be transcribed and scored, then it is thrown away. Audio is never stored.
3. **Review the answer.** You see what you said, five skill scores with notes, the parts worth keeping, and each word that got away, with your own sentence corrected. Tap any piece of a corrected sentence to see what it means and what it does there.
4. **See the language coming back.** Journey shows three measures for each session, per language:
   - **Staying in the language:** the share of your words that were in the language you're practising.
   - **Speaking pace:** words in that language per minute.
   - **Words back:** words that got away once and that you later used, and haven't lost again since.

   Switch between the three, pick a language, and narrow it to the last 30 or 90 days. Hover, tap, drag or use the arrow keys to choose a session and open its review. Below the chart is your speaking level, worked out as described next.

Sessions recorded before Hue started measuring have no numbers. They still show in History, but Journey leaves them out rather than guessing.

## How the speaking level is estimated

The speaking level is separate from the stage you picked, and it ignores the five skill scores, because those are graded against your stage.

- Only sessions where you answered the question asked, and that have measurements, count.
- Hue takes the median of each measure over your last 5 counted sessions. Before 3 counted sessions there is no level.
- Each level needs all three medians at or above its cutoffs:

  | Level | In the language | Words in the language | Words a minute |
  |---|---|---|---|
  | Understanding | 60% | 25 | 25 |
  | Rusty | 80% | 60 | 50 |
  | Back | 95% | 100 | 90 |

  Anything below Understanding is Fragments.
- The level only changes after two sessions in a row point the same way, so one good or bad day doesn't move it.

Languages count words differently (think of German compounds or Japanese, which doesn't put spaces between words), so the level is an estimate, not a certified level. The cutoffs live in one place, `progress/cutoffs.ts`, which can hold different cutoffs per language later.

## Privacy

- Hue works fully without an account. Everything then stays in this browser (IndexedDB).
- Audio is never stored, here or anywhere else.
- Signing in (Google or an email link) keeps scores, measurements, topics, words with their meanings and recall history in Supabase, so they follow you to other devices. The answer strip is saved only as word lengths and which words got away.
- Transcripts, quotes, written feedback, example sentences and the notes on corrected sentences stay on the device unless you turn on transcript sync in Profile.
- IP addresses, names and background answers are never stored. Daily limits keep only a salted hash of the IP.
- Profile lets you download your data or delete your account. The full policy is at [/privacy.html](https://hue-teal.vercel.app/privacy.html).
- Every table has row level security, so each person reaches only their own rows. The schema and access rules are in `supabase/migrations`.

## Run it locally

You need Node.js 22 (see `.nvmrc`) and Docker Desktop for the local database.

1. Install dependencies.
   ```bash
   npm install
   ```
2. Start the local Supabase and write `.env.development.local` for it. That file points the app at Docker and turns on a fake Gemini, so local work never touches live data or uses Gemini quota.
   ```bash
   npm run db:start
   npm run env:local
   ```
3. Run the app. The page and the `/api` functions run together on port 3000 (set `PORT` to change it).
   ```bash
   npm run dev
   ```

Delete `.env.development.local` to run against the values in `.env.local` instead.

## Checks

```bash
npm run typecheck
npm test                 # unit tests
npm run test:db          # access rules, in the local database
npm run test:integration # two-account, sync and limit tests; needs a dev server on port 3003 (PORT=3003 npx vite)
npm run build            # builds, then fails if a secret key, the Gemini key or test data reached the bundle
```

## Environment variables

| Name | Where | What |
|---|---|---|
| `VITE_SUPABASE_URL` | browser | The Supabase project address. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser | The publishable key (`sb_publishable_...`). |
| `SUPABASE_URL` | server | The same project address. |
| `SUPABASE_SECRET_KEY` | server only | A secret key (`sb_secret_...`), for account deletion and daily limits. |
| `IP_HASH_SALT` | server only | 64 hex characters (`openssl rand -hex 32`). Daily limits store a salted hash of the IP, never the IP. |
| `GEMINI_API_KEY` | server only | The Gemini API key. |
| `HUE_FAKE_GEMINI` | local only | `1` replaces Gemini with made-up answers. Ignored in production. Written by `npm run env:local`. |
| `MAILPIT_URL` | local tests only | The local inbox the sign-in tests read. Written by `npm run env:local`. |
| `HUE_DEV_URL` | local tests only | The dev server the integration tests call. Defaults to `http://localhost:3003`. |
| `PORT` | local only | The dev server port. Defaults to 3000. |

Only the two `VITE_` values reach the browser. `VERCEL_ENV` and `NODE_ENV` are set by Vercel and Node, not by you.

## Tech stack

- **App:** React 19 and TypeScript, built with Vite. Plain CSS, no UI framework.
- **On the device:** IndexedDB through `idb`.
- **Server:** Vercel functions in `api/`, which the Vite dev server also runs locally.
- **AI:** Google Gemini through `@google/genai`, for transcribing and scoring answers and for reading words aloud. Responses are checked with `zod`.
- **Accounts and sync:** Supabase (Postgres with row level security, Google and email-link sign-in).
- **Tests:** `node:test` with `tsx`, pgTAP for the database rules.
- **Hosting:** Vercel.

## Deploy your own

Push the repo to GitHub, import it into [Vercel](https://vercel.com), create a Supabase project, apply `supabase/migrations`, and add the first six environment variables above in Vercel.

## Credits

Hue started from [Lingo](https://github.com/Abdulkvng/lingo) by Abdulrahman Sadiq. Thank you for the original app.

Thanks to Linguardia for the idea of using distance to show data.

## License

MIT
