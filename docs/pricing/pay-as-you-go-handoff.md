# PAYG Wallet — Developer Handoff

**Last updated:** 21 December 2026
**Working branch:** `feature/payg-wallet-billing`
**Next implementation phase:** Phase 2 — Central usage metering & settlement

## Read first

1. [Implementation plan](./pay-as-you-go-implementation-plan.md) — approved product decisions, architecture, phased acceptance criteria and rollout constraints.
2. [Phase 0 inventory](./pay-as-you-go-phase-0-inventory.md) — current billing/payment/AI call paths, confirmed policy and baseline test evidence.
3. This handoff — exact current state and safe next actions.

## Completed

- **Phase 0:** codebase/call-path inventory; EPS unit and n8n workflow contract baselines; user-performed EPS sandbox checkout/status verification. No production payment.
- **Phase 1:** additive Wallet Prisma models, Decimal pricing/refund helpers, migration SQL and focused tests.
- Confirmed policy: account-level merchant wallet shared by all workspaces; BDT; ৳50 minimum top-up; EPS only; no trial; manual initial FX ৳125/USD; initial 5% markup configurable from 0–100%; all merchant-initiated AI calls billable; provider-reported cost preferred and estimated fallback explicitly marked.

## Current implementation boundary

- Wallet data model and pure calculation helpers exist, but **no application route or AI call path reads, reserves or debits a Wallet yet**.
- The new SQL file at `prisma/migrations/20261221151903_payg_wallet_billing/migration.sql` has **not** been applied to any database.
- `prisma migrate status` against the configured local connection reports that the connected `ChatsFly` database is not managed by Prisma Migrate. Project context identifies `ChatsFly_dev` as a separate development database. Do not apply this migration until the intended target and migration-history baseline/adoption strategy have been reviewed.
- No legacy credit, plan, payment, refund or usage data has been reset or deleted.
- The approved feature branch is local work intended to be pushed for continuation; do not push to `dev` or `main` directly.

## Phase 1 artifacts

- [Wallet schema](../../prisma/schema/billing.prisma)
- [User relation](../../prisma/schema/auth.prisma)
- [Decimal billing domain](../../lib/domain/wallet-billing.ts)
- [Focused tests](../../lib/domain/wallet-billing.test.ts)
- [Additive SQL migration](../../prisma/migrations/20261221151903_payg_wallet_billing/migration.sql)

The model uses BDT values at 8 decimal places and USD provider cost at 12 decimal places. It includes available/reserved balance, append-only ledger records, payment funding lots, reservation/funding allocations, per-usage settlements and funding attribution, idempotency keys, refund workflow state and pricing revisions. SQL includes check constraints for nonnegative/within-funded balances and valid pricing amounts.

## QA record

Passed during the final Phase 0/1 verification:

- `npx prisma validate --schema=prisma/schema`
- `npx prisma generate --schema=prisma/schema`
- `npx vitest run` — 70 files, 918 tests passed.
- `npx tsc --noEmit`
- `npx eslint lib/domain/wallet-billing.ts lib/domain/wallet-billing.test.ts`
- `git diff --check`

`npm run lint` fails on 188 errors and 131 warnings repo-wide; the final focused lint for the new domain files passes. Inspect the repo-wide lint baseline before treating it as related to PAYG.

The dev server started, but the root route did not return within 15 seconds; middleware returned a 307 on an admin API probe. The server was stopped. Do not treat this as application readiness verification.

## Start here: Phase 2

1. Confirm this branch and read all three documents above.
2. Trace how OpenRouter returns actual `usage.cost` and generation identifiers for each call; inventory direct Gemini/media calls and n8n callback payloads. Treat runtime n8n workflow version as unverified until checked.
3. Implement a shared, server-only `reserve → provider call → settle/release` service. Keep wallet mutation and immutable ledger writes atomic, enforce idempotency in the database, and fail closed before provider execution when funds cannot be reserved.
4. Ensure Next.js and n8n report individual provider calls with stable generation/call idempotency keys, cost provenance, usage details and the authenticated merchant account.
5. Add targeted tests for concurrent reservations, duplicate callback replay, failed provider calls, missing/estimated usage, exact-cost settlement, insufficient balance, partial reservation settlement and release.
6. Do not apply database migrations or enable live Wallet billing until the correct development DB and safe schema migration adoption process are approved and verified.
7. Update the implementation plan and this handoff with outcomes, QA commands/results, unresolved risks and the next phase before handing work off again.

## Safety constraints

- Never infer provider cost, FX, markup, wallet owner or trusted amount from client input.
- Do not translate legacy Credit balance into BDT.
- Keep account financial history/audit rows; no broad reset or destructive cleanup.
- Keep feature work on `feature/payg-wallet-billing`; no automatic push to `dev`/`main`.
- Do not claim settlement or refund completion before the corresponding atomic ledger write or external/manual EPS refund confirmation.
