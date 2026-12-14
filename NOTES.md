# SakhiSetu — build notes

Four-portal app built from the brief in `SakhiSetu Claude Code Build Prompt`.
One `/login` page. Login ID + PIN decides the portal. No OTP anywhere.

## Run it

```bash
npm install
npm run db:push     # create the local database from prisma/schema.prisma
npm run db:seed     # one SHG, 12 members, leader, buyer, 2 Ops users, 4 orders
npm run dev         # http://127.0.0.1:3000
```

Other scripts: `npm run typecheck`, `npm run test` (Vitest), `npm run build`, `npm run db:reset`.

Copy `.env.example` to `.env` and set `PIN_PEPPER` (32 random bytes, e.g. `openssl rand -hex 32`).
A local `.env` is already present for development; it holds only a dev pepper and a file database path.

## Demo logins

| Portal | Login ID | PIN | Who |
| --- | --- | --- | --- |
| Member | `KA-0412-07` (also 02–12) | `4821` | Producer |
| Team Leader | `KA-0412-01` | `246813` | Lakshmi Devi |
| Buyer | `BUY-CRAFT-01` | `135792` | Ananya Traders |
| Ops | `OPS-01` | `25803691` | Divya (approver) |
| Ops | `OPS-02` | `14703692` | Ravi (second approver) |

Request a reset/policy change with OPS-01 and approve it with OPS-02 — the same user cannot
approve her own request. Seeded orders: `ORD-1001` awaiting sample approval, `ORD-1002` voting,
`ORD-1003` delivered and ready for a gated payout, `ORD-1004` closed and paid (member pay slips).

## Database (this machine)

The app runs on **PostgreSQL**, per the brief:

- Local server: PostgreSQL 19 on `127.0.0.1:5432`.
- Role `sakhisetu` (password `sakhisetu`, CREATEDB for Prisma's shadow database), database
  `sakhisetu`. Created once from the `postgres` superuser.
- `DATABASE_URL="postgresql://sakhisetu:sakhisetu@127.0.0.1:5432/sakhisetu"` in `.env`.
- Migrations are committed under `prisma/migrations/` (`20261201171043_init`).
- The Docker CLI is not on this machine; `docker-compose.yml` remains as a portable alternative and
  maps to host port **5434** so it never collides with a local server.

Node 22.14, npm 10.9, Git 2.56 are present. `psql` lives at
`C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe` (not on the shell PATH).

## Stack

Next.js App Router + TypeScript strict + Tailwind v4, Prisma, Zod (available; server actions
validate explicitly), Vitest. Radix primitives, next-intl, pg-boss, PWA service worker,
Playwright and axe-core from the brief are **not** wired in (see Gaps).

## Sakhi, the floating agent (leader portal)

Every leader screen has a round **Sakhi** button (bottom-right, drag it anywhere; the
position is remembered per browser). Tap it and type what you want in plain language:
"close the vote on ORD-1002", "split the work on ORD-1002", "pay ORD-1003", or any
question about that order. The order code can be in the sentence or inferred from the
next 4-digit number. It works in three stages:

1. **Open and read.** You give an order code; `src/lib/agent/tools.ts` reads the order, quote, vote
tally, allocations, verified units, quality gate, invoice, payouts, disputes and recent ledger.
   Everything in that module only SELECTs.
2. **Plan.** `src/lib/agent/planner.ts` is deterministic: it returns the ordered steps with a
   one-line why and marks each as runnable, money (needs the leader PIN), needs-a-person, or waiting.
3. **Act.** A sentence naming an action runs `sakhiAction`, which calls the same service the UI
   uses, so role checks, DB transactions, the PIN re-ask and the audit log all still apply. It can
   open a vote, close and tally a vote, allocate units (an even split it suggests, which you
   confirm), and start a gated payout with your PIN typed into the panel. It only ever runs the
   step that is due next: ask for a payout before delivery approval and it explains what is
   missing instead of running anything. Every execution is audited as `SAKHI_STEP_RUN`.

It deliberately cannot vote (ballots are members only), approve a dispute (Ops only, dual approval),
pass the 10-point quality gate, or change a PIN — those steps link to the screen where a person
does it.

**API key.** Free-form answers use, in order: **Sarvam** (`SARVAM_API_KEY`, model
`sarvam-105b-conversations`, best Hindi/Kannada, same key as the app's voice features), then
**Gemini** (`GEMINI_API_KEY`, `GEMINI_MODEL` overrides the name since Google retires them), then the
rule-based plan alone. `NEXT_PUBLIC_COMPANION_LLM=on` gates both models. Whatever the provider, it
only sees the facts string: amounts always come from the database, never from the model. Generation
runs with a 20s timeout and falls back to the plan if the call fails or is slow. Smoke tests:
`scripts/check-chat.ts` (Sarvam, asks in Hindi and Kannada) and `scripts/check-gemini.ts`; neither
prints the key.

**Voice, like a voice assistant.** Sakhi talks. `src/lib/speech.ts` reads any answer
sentence by sentence through `/api/voice/speak` (Sarvam text-to-speech, `bulbul:v3`, voice
`priya`; override with `SARVAM_TTS_MODEL` / `SARVAM_TTS_SPEAKER`). Without a key or on a
failed call the phone's own speech synthesis reads the same words, so there is always sound.
Answers are spoken automatically while **Voice on** is lit; the header has 🔊 **Read this
page**, which reads the visible page inside `<main>` (controls and hidden text skipped, capped
so a tap cannot talk for minutes), a stop button while it talks, and a 🔊 **Listen** button
under every answer. Typing "read the whole page" (or "पेज पढ़ो" / "ಪುಟ ಓದು") is handled in
the browser, because the page lives there, not in the database; "stop" silences it.

## Where the rules live

- `src/lib/money.ts` — integer paise only, Indian digit grouping, spoken amounts.
- `src/lib/quote.ts` — price = (material + labour) / (1 − margin%), margin is a % of price, the
  platform fee is added on top as its own line.
- `src/lib/vote.ts` — 60% quorum, silence = abstain, majority of votes cast, 2/3 above the value limit.
- `src/lib/handoff.ts` — verified units only, each hand-off applied once, clamped to available units.
- `src/lib/pin.ts` — Argon2id over HMAC-SHA256(PIN, `PIN_PEPPER`), weak-PIN rejection.
- `src/lib/services/orders.ts` — order states, vote, allocation with a one-line "why", quality gate,
  delivery approval.
- `src/lib/services/money.ts` — payments, payout gate (vote + delivery + leader PIN), idempotent
  payout, pay slips, ledger entries.
- `src/lib/services/resets.ts` — reset by automated call, temporary PIN never returned, Ops resets
  need a second Ops user.
- `src/lib/ledger.ts` — append-only: no update or delete function; corrections are new events.
- `src/integrations/*` — one interface per provider, a sandbox client, and a mock used when the key
  is empty. Webhooks verify HMAC signatures and are idempotent (`WebhookEvent` unique key).

## Recreating the database

```bash
# one-time, as the postgres superuser
psql -h 127.0.0.1 -U postgres -c "CREATE ROLE sakhisetu LOGIN PASSWORD 'sakhisetu' CREATEDB;"
psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE sakhisetu OWNER sakhisetu;"

npx prisma migrate deploy   # apply committed migrations
npm run db:seed             # demo data
```

Using Docker instead: `docker compose up -d db`, then set
`DATABASE_URL="postgresql://sakhisetu:sakhisetu@127.0.0.1:5434/sakhisetu"` and run the same two
commands.

## Gaps and assumptions

- **Not built:** Playwright end-to-end tests, axe-core run, Lighthouse profile, the 10-minute undo
  stack, sample photos, the PWA offline queue with event ordering (offline shows the banner and the
  member update form carries a client id, so replays stay idempotent), pg-boss background jobs, and
  the Gemini companion behind its flag (adapter exists in `src/integrations/gemini`, flag
  `NEXT_PUBLIC_COMPANION_LLM=off`). No deployment/hosting was added, per the brief.
- **Translations:** `en` is complete; `hi` and `kn` cover the visible member/leader/buyer flows plus
  every Sakhi string, and fall back to English for the rest (currently 244 English keys each, mostly
  secondary screens: set-PIN flow, buyer documents/tracking, ops policy/voice/integrations).
  `npx tsx scripts/check-i18n.ts` lists keys used but missing, and now also lists what each locale
  lacks, because a key present only in English silently reads out English on a Hindi screen.
- **Fonts:** the Noto Sans stack is referenced with local fallbacks but font binaries are not
  bundled. Drop the woff2 files into `public/fonts` and add `@font-face` rules to `globals.css`.
- **Payments:** mock checkout marks a payment paid directly; the signed webhook path
  (`/api/webhooks/razorpay`) implements the real flow. A RazorpayX payout stays in `PROCESSING`
  until Ops reconciles it or the signed webhook confirms it.
- **Ops resets** place the mock call from the reset service; the temporary PIN is generated, hashed
  and handed only to the call adapter — never returned, logged, or stored in clear.
- **Buyer privacy:** buyer pages never show member names, phones or pay slips; tracking is
  group-level. Members never see another member's pay.
- **Identity assumption:** the leader is member 01 of the SHG, so her Login ID is the SHG code plus
  `-01` with a 6-digit PIN.
