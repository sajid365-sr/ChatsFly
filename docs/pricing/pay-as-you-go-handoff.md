# PAYG Wallet — Developer Handoff

**Last updated:** 22 December 2026
**Working branch:** `feature/payg-wallet-billing`
**Current phase:** Phase 7 code retirement and approved database migration complete; Phase 8 verification underway, rollout pending

## Read first

1. [Implementation plan](./pay-as-you-go-implementation-plan.md) — approved product decisions, architecture, phased acceptance criteria and rollout constraints.
2. [Phase 0 inventory](./pay-as-you-go-phase-0-inventory.md) — current billing/payment/AI call paths, confirmed policy and baseline test evidence.
3. This handoff — exact current state and safe next actions.

## Completed

- **Phase 0:** codebase/call-path inventory; EPS unit and n8n workflow contract baselines; user-performed EPS sandbox checkout/status verification. No production payment.
- **Phase 1:** additive Wallet Prisma models, Decimal pricing/refund helpers, migration SQL and focused tests.
- **Phase 2:** Decimal provider-cost resolution prefers OpenRouter `usage.cost`, with an explicitly estimated token-price fallback. A server-only Wallet service and feature-flagged Next.js/n8n gateways reserve and settle provider attempts. The initial additive migration and database-backed concurrency/replay tests passed against `ChatsFly`.
- **Phase 3:** EPS Wallet top-up, exactly-once crediting, history/receipt, amount validation and database verification.
- **Phase 4:** Wallet refund request/state handling, ledger corrections, manual EPS execution and database verification.
- **Phase 5:** Admin pricing/economics, usage review/audit, wallet adjustments/suspension and ledger inspection; additive audit migration deployed and database verified.
- **Phase 6:** Merchant Wallet usage dashboard, low-balance CTA, localized email/in-app alerts, channel preferences, top-up/refund notifications and database verification.
- **Phase 7 (code complete):** Public pricing and landing copy are PAYG/BDT-only; public pricing API exposes only the BDT minimum top-up; `/admin/pricing` redirects to Wallet billing; legacy Admin billing writes return 410; plan/credit checkout, trial/reset/downgrade cron routes, obsolete EPS sandbox routes and referral tracking were retired. Legacy invoice details are read-only. Admin workspace economics and AI observability use settled Wallet billing rather than subscription plan prices. Historical database rows remain intact.
- Confirmed policy: account-level merchant wallet shared by all workspaces; BDT; ৳50 minimum top-up; EPS only; no trial; manual initial FX ৳125/USD; initial 5% markup configurable from 0–100%; all merchant-initiated AI calls billable; provider-reported cost preferred and estimated fallback explicitly marked.

## Current implementation boundary

- The `payg_wallet_billing` feature flag defaults to **off**. Keep it off until Phase 8 rollout is explicitly approved.
- Next.js provider attempts and the internal `/api/internal/ai-gateway/v1` OpenAI-compatible chat/embedding routes use the Wallet service for reserve → provider → settle. Provider-reported OpenRouter cost is preferred; missing/ambiguous usage or an over-reservation remains held for review.
- Of the currently running workflows, `Core-AI-Brain` and `Source-File-Upload` make provider calls and their local exports now route chat, image/audio, PDF OCR, and embedding calls through the gateway. `Facebook-Integration`, `WhatsApp-Integration`, `Instagram-Integration`, and `Web-Playground-Integration` invoke Core-AI-Brain and need no direct provider changes; Core derives channel from `channel` or `platform`. `Typing-Keepalive` only maintains the channel typing indicator and is not billable AI usage. These are importable JSON edits only; no active n8n workflow was changed or published.
- `Core-AI-Brain` sends `billingMode: "wallet_gateway"` to the Automation Gate and usage callback. When the flag is enabled, this prevents legacy credit checks/charges from duplicating per-request Wallet settlement.
- Create an n8n OpenAI API credential named `ChatsFly Wallet Gateway`; use the intended app host plus `/api/internal/ai-gateway/v1` and that environment's `N8N_CALLBACK_SECRET` as the API key. Do not use the production host for staging. The authenticated `GET /models` route returns an empty model list only for n8n credential validation; it does not test OpenRouter connectivity or enable billing. Actual chat and embedding requests use POST routes and still require the Wallet flag and provider configuration. Create/confirm a Header Auth credential named `Callback Secret` that sends `x-callback-secret` with the same environment secret.
- Importing the changed workflows while the flag is off will make gateway-backed AI calls fail closed. Keep them out of the active instance until Wallet funding, gateway credentials, and the intended application host are ready.
- The additive SQL migration at `prisma/migrations/20261221151903_payg_wallet_billing/migration.sql` was applied to the user-confirmed `ChatsFly` pre-launch database through the SSH tunnel. No existing wallet, credit, payment, refund, or usage data was reset or translated.
- The additive migrations `20261222120000_payg_usage_review_audit` and `20261222120001_wallet_low_balance_alerts` were applied to the user-confirmed `ChatsFly` database through the active tunnel. `20261222120002_retire_legacy_billing_defaults` was subsequently applied to `ChatsFly` after explicit user approval; it changes column defaults only and did not rewrite existing rows.
- `prisma migrate dev` cannot rebuild the historical shadow database because the old `20261023000000_add_chat_session_status` migration references a `chatbot` schema before it exists. No migration from that failed command was applied; reviewed SQL migrations were deployed with `prisma migrate deploy`.
- `prisma.config.ts` points Prisma to `prisma/migrations`. After applying the Phase 7 migration, `prisma migrate status` confirmed that `ChatsFly` is up to date.
- `prisma migrate diff` still reports the pre-existing `Chunk.id` default expression mismatch and the raw GIN full-text index as absent from the Prisma datamodel. The index exists in the database and is intentionally defined by SQL; these unrelated schema-diff findings were not changed.
- The opt-in [database integration suite](../../lib/services/wallet-usage-billing.integration.test.ts) passed 16/16 tests against `ChatsFly`, including EPS top-up, manual refund completion/failure, review audit fields and low-balance alert deduplication/recovery. The low-balance test scopes its scan to its temporary fixture and cleans up its records.
- No legacy credit, plan, payment, refund or usage data has been reset or deleted.
- The approved feature branch is local work intended to be pushed for continuation; do not push to `dev` or `main` directly.

## Phase 1 artifacts

- [Wallet schema](../../prisma/schema/billing.prisma)
- [User relation](../../prisma/schema/auth.prisma)
- [Decimal billing domain](../../lib/domain/wallet-billing.ts)
- [Focused tests](../../lib/domain/wallet-billing.test.ts)
- [Additive SQL migration](../../prisma/migrations/20261221151903_payg_wallet_billing/migration.sql)

The model uses BDT values at 8 decimal places and USD provider cost at 12 decimal places. It includes available/reserved balance, append-only ledger records, payment funding lots, reservation/funding allocations, per-usage settlements and funding attribution, idempotency keys, refund workflow state and pricing revisions. SQL includes check constraints for nonnegative/within-funded balances and valid pricing amounts.

## Latest QA record

- `npx vitest run` — 76 files passed, 1 database-only file skipped; 915 passed, 16 skipped.
- Focused Wallet alert policy and email-template tests — 4 passed.
- `PAYG_DATABASE_TESTS=1 npx vitest run lib/services/wallet-usage-billing.integration.test.ts` — 16 passed against `ChatsFly`.
- `npx prisma validate --schema=prisma/schema` — passed.
- `npx prisma migrate deploy --schema=prisma/schema` — applied `20261222120002_retire_legacy_billing_defaults` after explicit user approval.
- `npx prisma migrate status --schema=prisma/schema` — all 21 migrations applied; `ChatsFly` is up to date.
- Read-only `PlatformSetting` check — no stored PAYG override; `payg_wallet_billing` remains off by its default.
- `npx tsc --noEmit` — passed.
- `npx prisma validate --schema=prisma/schema` — passed after Phase 7 changes.
- Focused ESLint on the changed automation, referral, Wallet-observability, auth, layout and sidebar files — passed. Including `app/(admin)/admin/observability/page.tsx` reports its pre-existing `react-hooks/set-state-in-effect` diagnostic on the initial report-fetch effect.
- Focused ESLint on Wallet policy/alert logic, notification services, API routes, and usage dashboard — passed. The existing `mail.ts` `any` diagnostic and notification settings page warnings were excluded.
- `npm run lint` — still fails on repository-wide issues (152 errors, 130 warnings).
- n8n node-schema validation — chat model, embeddings, PDF OCR, image/audio requests and billing callback configs passed; local workflow JSON and connection references parse.
- OpenRouter request tests confirm `usage.include` is sent for chat completions but omitted from embeddings requests.
- The Wallet Gateway's authenticated `GET /models` response supports n8n's OpenAI-compatible credential check without exposing a global provider model catalogue.
- `npx vitest run "app/api/internal/ai-gateway/v1/[...path]/route.test.ts"` — 3 passed; `npx eslint "app/api/internal/ai-gateway/v1/[...path]/route.ts" "app/api/internal/ai-gateway/v1/[...path]/route.test.ts"` and `npx tsc --noEmit` passed.
- Workflow contract tests cover Core-AI-Brain, Source-File-Upload, all four Core callers, and the non-billable Typing-Keepalive flow.
- `npx vitest run lib/n8n/wallet-gateway-workflow.test.ts lib/n8n/file-ingestion-workflow.test.ts` — 2 files, 7 tests passed.
- Phase 8 local smoke — `npm run dev` became ready; `/api/pricing/payg` returned HTTP 200 with `{"currency":"BDT","minimumTopUpBdt":"50"}` and `/pricing` rendered in the browser.
- Public pricing browser QA — Light and Dark themes rendered; 375px and 1440px viewports had no horizontal overflow. This does not cover the signed-in merchant dashboard.
- Read-only `ChatsFly` check found one EPS Sandbox Wallet top-up in the last 24 hours: BDT 500, payment status `paid`/`complete`; the `eps_topup` funding lot and referenced `topup` ledger amount match. The user also confirmed the Wallet balance appeared.
- Authenticated `/dashboard/usage` check showed the test merchant's BDT 500 Wallet balance, BDT 0 reserved, and BDT 0 AI spend. This confirms dashboard access and the credited balance only; low-balance, refund, and AI settlement flows remain unverified.
- Read-only n8n inspection found the active `Core-AI-Brain` and `Source-File-Upload` versions do not use the Wallet Gateway; the local exports do. The connected instance reports `Instagram-Integration` and `WhatsApp-Integration` inactive, unlike the user's earlier description. Confirm the intended n8n instance/workflow set before staging execution. No workflow was changed or published.
- Real n8n staging execution, low-balance/refund flows, and settled Wallet AI usage/ledger reconciliation remain unverified. The approved database migration was applied; the PAYG feature flag remains off and no app deployment was changed.
- `git diff --check` — passed after cleanup.

## Remaining work

1. Keep the feature flag off; the approved Phase 7 migration is already applied. Do not reset or rewrite financial history.
2. Complete authenticated merchant Wallet, low-balance, refund, and AI usage/settlement checks.
3. Have the user import/publish the local Wallet Gateway exports to the intended n8n staging instance, then verify executions. First confirm the active Instagram/WhatsApp workflow discrepancy; this session does not publish workflows.
4. Record the missing pre-migration backup/rehearsal as a rollout exception; no migration is pending. Rehearse any future schema change on an isolated backup before approval/application.
5. Follow the runbook below and obtain explicit approval before enabling the flag or deploying.

## Phase 8 — Staged rollout runbook

### Go/no-go

- Keep `payg_wallet_billing` off until the EPS payment, `WalletFundingLot`, and `WalletLedgerEntry` agree; the authenticated merchant Wallet, low-balance, and refund flows pass; and the changed n8n exports have been imported and exercised in the intended staging instance.
- Before any future schema migration, rehearse against a backup/isolated database and record the result. The Phase 7 defaults migration has already been applied to `ChatsFly`; this runbook does not treat that application as a rehearsal.
- Start only with an explicitly approved staging environment and a small, deterministic user/workspace allowlist. The Admin Feature Flags panel and `PUT /api/admin/system/flags` support `environments`, `userIds`, `workspaceIds`, and `rolloutPercentage`; use the user/workspace fields rather than a broad role for the approved merchant test. Do not enable production or broaden rollout without explicit approval.

### Monitor and reconcile

- In Admin Billing, inspect Wallet balances, funding/refunds, ledger activity, and the usage-review queue. In Admin Observability, compare provider cost with settled Wallet billed amounts; do not treat provider spend as merchant revenue.
- Treat `review_required` settlements, unexpected reserved balances, EPS amount mismatches, duplicate payment references, and repeated gateway errors as stop-and-investigate signals. The economics endpoint exposes review-required settlements at `GET /api/admin/wallet/economics`; the Admin API is required.
- For each EPS top-up, match the paid `PaymentTransaction` to its `WalletFundingLot` (`sourceType: eps_topup`) and `WalletLedgerEntry` (`eventType: topup`, reference to that payment). Verify the EPS-verified amount, funded amount, ledger amount, and post-credit Wallet balance agree. Never grant a second credit manually.
- For AI usage, reconcile the provider usage/cost and cost source against the settlement, markup, billed amount, and corresponding ledger entry. Resolve ambiguous or over-reservation cases through the Admin review/release flow, preserving the audit note and actor.
- For EPS escalation, preserve the merchant transaction reference, EPS transaction reference, amount, currency, timestamp, and sanitized status/error response. Never send credentials, card data, or unredacted customer details.

### Rollback

- If metering, settlement, or payment reconciliation is uncertain, stop expanding the rollout and disable new wallet-gateway workflow executions in n8n; then set the feature flag off through the Admin Feature Flags API. Verify the effective flag is off.
- With the flag off, gateway-backed AI fails closed. Do not route calls back to retired Plan/Credit billing or allow an unmetered provider path as a fallback.
- Preserve Wallet balances, payment records, funding lots, settlements, and ledger entries. Keep unresolved reservations/settlements for Admin review; reconcile or release only through the existing audited actions. Do not edit financial rows directly or delete history.
- Resume only after the cause is understood, reconciliation is complete, staging is re-tested, and the user explicitly approves re-enablement.

## Phase 2 work in this checkout

- [Provider cost resolver](../../lib/domain/wallet-provider-cost.ts) and focused tests prefer valid provider-reported cost; when absent, they estimate from the model snapshot and identify that provenance.
- [Wallet usage billing service](../../lib/services/wallet-usage-billing.ts) reserves across funding lots under a Wallet row lock, updates Wallet balances and ledger atomically, settles with FX/markup snapshots, attributes consumed funding, and supports idempotent release.
- [Next.js AI gateway](../../lib/ai/gateway.ts) and the internal [OpenAI-compatible Wallet Gateway](../../app/api/internal/ai-gateway/v1/[...path]/route.ts) meter server-side provider attempts and generation-level n8n requests. Streaming is rejected because settlement requires a complete provider response.
- `wallet_gateway` billing contracts are present in Automation Gate and legacy usage callbacks. PAYG-enabled legacy chatbot/widget credit checks are bypassed only where the metered gateway path is used; unmetered provider results fail closed.
- The n8n exports [Core-AI-Brain.json](../n8n-JSON/Core-AI-Brain.json) and [Source-File-Upload.json](../n8n-JSON/Source-File-Upload.json) route chat, media, PDF OCR, and embeddings through the gateway. They are local files only; active runtime workflows have not been modified.
- Missing/ambiguous provider outcomes and charges exceeding reservations are held for review; Phase 5 Admin manual review tooling is available.
- `ChatsFly` migration history is baselined and up to date; the 16 opt-in database tests pass and clean up their temporary records.
- Keep the feature flag off; do not import the local workflow exports into the active instance until Phase 8 rollout is prepared and explicitly approved.

## Safety constraints

- Never infer provider cost, FX, markup, wallet owner or trusted amount from client input.
- Do not translate legacy Credit balance into BDT.
- Keep account financial history/audit rows; no broad reset or destructive cleanup.
- Keep feature work on `feature/payg-wallet-billing`; no automatic push to `dev`/`main`.
- Do not claim settlement or refund completion before the corresponding atomic ledger write or external/manual EPS refund confirmation.
