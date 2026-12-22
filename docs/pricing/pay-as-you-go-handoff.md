# PAYG Wallet — Developer Handoff

**Last updated:** 22 December 2026
**Working branch:** `feature/payg-wallet-billing`
**Current phase:** Phase 7 code retirement and approved database migration complete; Phase 8 staging verification underway, rollout pending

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
- The confirmed staging n8n instance now has active/published `Core-AI-Brain` and `Source-File-Upload` workflows. For staging, all hard-coded chat, embedding, media, and PDF OCR Gateway URLs were corrected to `https://dev.chatsfly.com/api/internal/ai-gateway/v1`; the model/embedding credential uses the same staging base URL. The Source document loader is configured for its connected custom text splitter. These workflow changes were published only to staging; production was not changed. The local JSON exports match staging. For production later, retarget the Gateway URLs and credential only after the production app route and secrets are deployed.
- `Facebook-Integration`, `WhatsApp-Integration`, `Instagram-Integration`, and `Web-Playground-Integration` invoke Core-AI-Brain and need no direct provider changes; Core derives channel from `channel` or `platform`. `Typing-Keepalive` only maintains the channel typing indicator and is not billable AI usage.
- `Core-AI-Brain` sends `billingMode: "wallet_gateway"` to the Automation Gate and usage callback. When the flag is enabled, this prevents legacy credit checks/charges from duplicating per-request Wallet settlement.
- The user confirmed the staging n8n OpenAI credential test succeeds. The active instance labels its credential `OpenAI account`; the imported export may use a different local credential name, which must be mapped to the same staging Base URL and that environment's `N8N_CALLBACK_SECRET`. This tests only the authenticated `GET /models` compatibility route; it does not test OpenRouter connectivity, a real chat/embedding request, or wallet billing. The Header Auth credential `Callback Secret` must send `x-callback-secret` with the same staging secret.
- The staging workflows are published, but the feature flag remains unchanged and must stay off except for a narrowly scoped, explicitly approved test merchant/workspace. Gateway calls fail closed while the flag is off; do not enable it through direct database writes.
- The additive SQL migration at `prisma/migrations/20261221151903_payg_wallet_billing/migration.sql` was applied to the user-confirmed `ChatsFly` pre-launch database through the SSH tunnel. No existing wallet, credit, payment, refund, or usage data was reset or translated.
- The additive migrations `20261222120000_payg_usage_review_audit` and `20261222120001_wallet_low_balance_alerts` were applied to the user-confirmed `ChatsFly` database through the active tunnel. `20261222120002_retire_legacy_billing_defaults` was subsequently applied to `ChatsFly` after explicit user approval; it changes column defaults only and did not rewrite existing rows.
- `prisma migrate dev` cannot rebuild the historical shadow database because the old `20261023000000_add_chat_session_status` migration references a `chatbot` schema before it exists. No migration from that failed command was applied; reviewed SQL migrations were deployed with `prisma migrate deploy`.
- `prisma.config.ts` points Prisma to `prisma/migrations`. After applying the Phase 7 migration, `prisma migrate status` confirmed that `ChatsFly` is up to date.
- `prisma migrate diff` still reports the pre-existing `Chunk.id` default expression mismatch and the raw GIN full-text index as absent from the Prisma datamodel. The index exists in the database and is intentionally defined by SQL; these unrelated schema-diff findings were not changed.
- The opt-in [database integration suite](../../lib/services/wallet-usage-billing.integration.test.ts) passed 16/16 tests against `ChatsFly`, including EPS top-up, manual refund completion/failure, review audit fields and low-balance alert deduplication/recovery. The low-balance test scopes its scan to its temporary fixture and cleans up its records.
- No legacy credit, plan, payment, refund or usage data has been reset or deleted.
- The implementation commit `1d6b715` was pushed to `feature/payg-wallet-billing` and merged/pushed to `dev`; `main` was untouched. Current Phase 8 workflow-export, test, and handoff updates are local and uncommitted. Do not push them unless the user asks.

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
- The published staging `Core-AI-Brain` and `Source-File-Upload` workflows were verified through n8n after the user's publish. A production-host mismatch in Gateway HTTP nodes was corrected to the staging host; the Source custom text splitter validation issue was also corrected. No executions were found after publish, so no live AI or source-ingestion test has run.
- The database integration suite (16), workflow contract tests (7), and Gateway route tests (3) pass (26 distinct focused tests); `prisma migrate status --schema=prisma/schema` confirms all 21 migrations are applied. The EPS Sandbox BDT 500 funding lot and ledger still reconcile.
- The authenticated staging Admin Billing page and merchant `/dashboard/usage` now both confirm BDT 500 available, BDT 0 reserved, and BDT 0 AI spend. `GET /api/wallet/usage` returns HTTP 200 with the same values.
- A scoped `payg_wallet_billing` test was configured only through Admin for `environments: ["staging"]` and the Trendirect workspace. The Playground prompt returned HTTP 503, `Wallet billing is not enabled yet.` The chat route checks the flag before calling its n8n webhook, so no provider or n8n execution and no charge occurred. The flag was immediately turned off and verified as `enabled: false`; the staging environment and workspace allowlist remain recorded.
- The 503 indicates a runtime environment or workspace-context mismatch. `getAppEnv()` uses `APP_ENV`; on a production build, an unset/invalid `APP_ENV` falls back to `production`, which will not match the staging-only flag. Do not broaden the flag to production or remove its environment restriction. Confirm the dev deployment's `APP_ENV=staging` and the agent's effective `workspaceId` before retrying.
- The Admin health page still reports the n8n engine offline, while the n8n integration lists both published workflows as active. No live workflow execution has been confirmed. Live settlement/ledger reconciliation, source ingestion and embedding, low-balance behavior, and staging refund UI/admin flow remain unverified.
- `git diff --check` — passed after cleanup.

## Remaining work

1. Confirm the dev deployment sets `APP_ENV=staging` and that the Playground agent resolves to the allowlisted Trendirect workspace. Keep the PAYG flag off until this is verified.
2. Retry one small Playground/Core-AI-Brain prompt with the flag restricted to staging and the approved workspace. Reconcile provider usage/cost, settlement, ledger, Wallet balance delta, zero reserved balance, and no `review_required` settlement; disable the flag immediately afterward.
3. Resolve the Admin health probe's n8n-offline report and confirm execution in n8n. Then run a small Source-File-Upload text-file ingestion and retrieval test, verify embedding settlement, and remove only the created test source through the supported flow.
4. Verify low-balance blocking on an isolated test wallet and the refund request/admin flow using test data. Do not initiate an external EPS refund without separate approval.
5. Record the missing pre-migration backup/rehearsal as a rollout exception; no migration is pending. Rehearse any future schema change on an isolated backup before approval/application.
6. Do not switch production base URLs, deploy production, or enable its flag until staging tests pass and the user explicitly approves cutover.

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
