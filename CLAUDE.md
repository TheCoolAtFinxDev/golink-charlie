# GoLink Charlie — FinX Fan Challenge

Peer-to-peer football prediction platform with real-money stakes (Maloti, `M`). 10% platform fee.
Owner: FinX Pty Ltd. Previously developed in `C:\development\golink-suite-v0.1` (see `golink-suite-v0.1-main.zip`).

## Layout
- `backend/` — Express 5 + Prisma 7 (SQLite via better-sqlite3 adapter), JWT auth, Swagger at `/api-docs`, port 8819
- `flutter-app/` — primary client (17 screens). API base: `--dart-define=API_BASE_URL=http://<host-ip>:8819/api`
- `react-app/` — secondary Vite/React 19 client (7 views), behind Flutter; keep-or-drop decision pending.
  **Out of date:** its register/deposit/withdraw calls predate DOB + Golink Transact and will get 400s.
- `UX-Design/` — 12 target mockups; `implementation-plan/` — original plan + prompt pack (describes NestJS/Angular/Supabase, which was NOT what got built)

## Run
```
cd backend
cp .env.example .env        # set JWT_SECRET (>=32 chars) — server exits otherwise
npm install
npx prisma generate
npx prisma migrate deploy   # migrations live in prisma/migrations (0_init … 3_markets)
npm run dev
npm test                    # vitest; each file gets a private SQLite DB built by replaying the migrations
```
- `dev.db` holds real user records — gitignored; never commit or share it. Backups go in `backend/backups/` (gitignored).
- Payments: set `GOLINK_TRANSACT_API_KEY` (sandbox `glk_test_…`), register the webhook once with
  `npx ts-node scripts/register-transact-webhook.ts https://<public-host>/api/payments/webhooks/golink-transact`
  and put the one-time secret in `GOLINK_TRANSACT_WEBHOOK_SECRET`. UAT without Transact: `PAYMENTS_MOCK=true`.
- UAT replay of past tournaments: `UAT_PROXY=true` and point `API_FOOTBALL_BASE_URL` at `http://localhost:8820`.
- Flutter: `flutter analyze` needs Windows Developer Mode (symlinks); `dart analyze lib` works without it.

## Money rules (do not break)
- **All money is integer cents** (`…Cents Int` columns). Requests take Maloti and go through `parseMoney()` (≤2 decimals);
  responses are converted by the `moneyResponses` middleware (`xCents` → `x` in Maloti). Never do float arithmetic on money.
- Every balance change happens inside `prisma.$transaction` with a matching `Transaction` row.
- Debits go through `debit()` in `src/lib/money.ts` (conditional UPDATE — never check-then-decrement).
- Money-moving state transitions are claimed with `updateMany` + `count === 1`; abort (throw) if 0.
- All payouts/refunds/voids live in `src/lib/settlement.ts` (`settleMatch`, `voidMatch`, `expirePendingChallenges`,
  `declineChallengeTx`, `cancelGroupChallenge`, `reconcileClosedMatches`) — all idempotent. Routes never pay out directly.
- Deposits/withdrawals live in `src/lib/payments/service.ts`: deposit credited only on provider SUCCEEDED; withdrawal funds
  held at request and refunded on FAILED/CANCELLED. Unknown outcomes (timeouts/5xx) are **never** treated as failure — the
  payment stays open and is resubmitted with the same idempotency key. Webhook bodies are not trusted: status is re-read
  from the Transact API.
- Fees, rounding remainders and score-query revenue are credited to the platform account (`PLATFORM_USER_ID = 'platform'`),
  so every account's balance == SUM(its COMPLETED ledger rows) and settlement conserves money. Tests assert both.
- 1v1 rule is **sender vs the field** on every market: sender wins only if prediction === market outcome; otherwise the
  receiver wins (incl. a draw when the sender picked a team). No draw refunds. Backers follow the side they backed.
- Markets (`src/lib/markets.ts`): MATCH_RESULT (winner incl. ET/penalties), BOTH_TEAMS_SCORE and OVER_UNDER_2_5 (90-minute
  score). Goal markets without a recorded score stay open — never refunded.
- New 1v1 action is closed at kickoff time (`startTime`), not only by cached status.
- Match/result/seed/settlement routes are admin-only (`requireAdmin` in `src/middleware/auth.ts`).
- Schema changes need a new folder in `prisma/migrations/` (tests replay them); data-carrying SQLite rebuilds must be
  hand-checked on a copy of dev.db before `migrate deploy`.

## Compliance rules in code
- Registration requires `dateOfBirth` (18+, `src/lib/age.ts`) and an 8+ char password. Legacy accounts set DOB once via
  `PATCH /users/profile`; deposits require a DOB on file (`code: DOB_REQUIRED`).
- Withdrawals require approved KYC (`isVerified`). KYC is open to everyone; the engagement score only gates public challenges.
- Auth endpoints rate-limited (`AUTH_RATE_LIMIT`, default 20 / 15 min / IP); `CORS_ORIGINS` allow-list; helmet headers.

## Status — 2026-11-16
- Steps 2 and 3 done except items below. Commits on `main`: baseline → settlement engine → security → integer cents +
  Golink Transact payments + KYC → markets → Flutter client.
- dev.db: fee-ledger repair applied; migrations 1–3 applied and verified value-for-value (0 ledger mismatches).
- 81 backend integration tests; Flutter `dart analyze`: 0 errors.
- Payments are built against the Golink Transact sandbox spec but **not yet exercised against the live sandbox**
  (needs an API key and a public webhook URL).

## Next
1. Golink Transact sandbox end-to-end: API key, webhook registration, one real deposit + withdrawal per rail.
2. Admin match-result entry in Flutter (API takes `{ homeGoals, awayGoals, outcome? }`; no UI yet) and a cancel-match button.
3. React app: update or drop (register/deposit/withdraw are out of date).
4. Golink Wallet GSMA adapter implementing `PaymentProvider` (planned long-term rail).
5. Product: next competition(s) to seed.
6. Postgres for production (concurrent-claim guards are only meaningfully exercised there).
7. Lesotho gambling licence before real-money launch.
