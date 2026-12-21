# Pay-as-you-go Phase 0 — Baseline Inventory

**তারিখ:** ২১ ডিসেম্বর ২০২৬
**অবস্থা:** কোডবেস inventory, local contract test ও EPS sandbox checkout/status end-to-end সম্পন্ন; ব্যবসায়িক policy-ও confirmed।
**সীমা:** এই ধাপে application code, schema, payment data বা n8n workflow পরিবর্তন করা হয়নি।

## ১. সিদ্ধান্তের জন্য বর্তমান baseline

### Plan, Region ও entitlement

| এলাকা | বর্তমান source / আচরণ |
|---|---|
| Plan catalog ও limits | [plan-config.ts](../../lib/domain/plan-config.ts)-এ BD/Global plan, chatbot/integration limit, allowed channel, E-commerce access, included credit, Pro mode ও trial duration আছে। |
| Runtime limit checks | [usage-limit.ts](../../lib/domain/usage-limit.ts)-এ chatbot তৈরি, integration/channel এবং E-commerce gate আছে। এগুলো যথাক্রমে chatbot/integration connect, courier এবং order API-তে ব্যবহৃত। |
| AI model/mode access | [plan-model-access.ts](../../lib/ai/plan-model-access.ts) ও [chat-models.ts](../../lib/ai/chat-models.ts) plan অনুযায়ী Simple/Pro ও model preset সীমিত করে; chat setup/save, chat proxy ও widget path-এ model resolution আছে। |
| Usage ও merchant UI | [usage route](<../../app/api/usage/route.ts>) Plan, E-commerce entitlement, credit balance/allowance ও trial তথ্য পাঠায়; dashboard payment, usage, current-plan এবং pricing UI-তেও Plan/Credit দৃশ্যমান। |
| Trial lifecycle | [trial.ts](../../lib/domain/trial.ts) integration connect-এর সময় trial শুরু ও eligibility নির্ধারণ করে। [process-downgrades route](<../../app/api/cron/process-downgrades/route.ts>) expired trial process করে; [plan-downgrade.ts](../../lib/domain/plan-downgrade.ts)-এ trial expiry ও scheduled downgrade logic আছে। |
| Credit lifecycle | [credit-resolver.ts](../../lib/ai/credit-resolver.ts), [credit-config.ts](../../lib/domain/credit-config.ts), [admin-credits.ts](../../lib/services/admin-credits.ts) এবং [reset-credits route](<../../app/api/cron/reset-credits/route.ts>) model/action credit, admin grant/deduct ও recurring allowance নিয়ন্ত্রণ করে। |
| Pricing/top-up catalog | [pricing-catalogue.ts](../../lib/domain/pricing-catalogue.ts) dynamic price/coupon ও [payment-packages.ts](../../lib/domain/payment-packages.ts) fixed Plan এবং Plan-specific Credit top-up pack সংজ্ঞায়িত করে। Checkout package ID নেয়; merchant-এর custom amount নেই। |

Plan gate-এর প্রধান API entry point হলো `canCreateChatbot`, `canAddIntegration`, `canUseEcommerce`, `planAllowsPlatform`, `planAllowsEcommerce` ও `resolveModelForPlan`। এগুলোর call-site chatbots/integration routes, courier/orders routes, widget এবং merchant usage/UI-তে ছড়ানো। Retirement phase-এ এই canonical helper ও call-site—দুটিই বদলাতে হবে; শুধু pricing page সরালে entitlement উঠে যাবে না।

### Payment gateway ও refund

| পথ | বর্তমান আচরণ |
|---|---|
| Region routing | [region.ts](../../lib/core/region.ts)-এ BD-র `paymentGateway` বর্তমানে `eps`; Global USD view দেখায় কিন্তু payment gateway নেই। তবে comments-এ UddoktaPay লেখা রয়ে গেছে। |
| Gateway router | [charge route](<../../app/api/payments/charge/route.ts>) region দেখে EPS বা UddoktaPay route-এ forward করে। UddoktaPay-এর charge, verify, webhook, cancel এবং invoice-pay route এখনও আছে এবং সরাসরি address করা যায়। |
| EPS checkout | [EPS charge route](<../../app/api/payments/eps/charge/route.ts>) fixed package ID, plan eligibility, catalogue/coupon price দিয়ে checkout বানায়। এটি custom BDT top-up amount গ্রহণ করে না। |
| EPS verification | [eps.ts](../../lib/services/eps.ts), EPS verify/IPN/cancel routes provider status ও expected amount মিলিয়ে `finalizePayment()` ডাকে। EPS service-এ checkout ও status verification আছে; refund executor নেই। |
| Stripe | Runtime Stripe SDK/checkout route পাওয়া যায়নি; `.env.example`-এ legacy placeholder এবং `scripts/remove-stripe.ts`-এ পুরোনো transaction মুছে দেওয়ার destructive utility আছে। ওই cleanup script এই কাজে চালানো হয়নি। |
| Refund | Merchant request [refund-request route](<../../app/api/payments/refund-request/route.ts>)-এ জমা হয়। Admin billing action refund status `refunded` করতে পারে, কিন্তু gateway-তে অর্থ পাঠায় না। `recordGatewayRefund()`-ও record/notify করে; EPS API executor নেই। |
| Persistence | [billing.prisma](../../prisma/schema/billing.prisma)-তে `PaymentTransaction.amount`, `refundAmount`, `RefundRequest.amountRequested`, `AIUsageLog.costUsd/costBdt` `Float`; Wallet account/ledger/reservation/top-up funding lot model নেই। |

`project_analysis.md`, [region.ts](../../lib/core/region.ts), [plan-config.ts](../../lib/domain/plan-config.ts) ও [payment-packages.ts](../../lib/domain/payment-packages.ts)-এর payment/region বর্ণনায় UddoktaPay, EPS ও Global-এর তথ্য একরকম নয়। এগুলো implementation documentation update-এ সংশোধন করতে হবে; এই inventory ধাপে পরিবর্তন করা হয়নি।

### Refund-এর বর্তমান semantics

- Refund request-এ transaction amount পর্যন্ত অনুরোধ করা যায়; paid top-up-এর অব্যবহৃত অংশ আলাদা করে গণনা করা হয় না।
- Admin-এর বর্তমান `refund` action কেবল local row-তে refunded status/amount লেখে; “completed” মানে EPS-এ টাকা ফেরত—এমন নিশ্চয়তা নেই।
- Wallet correction credit-এর append-only ledger নেই; বর্তমান credit adjustment আলাদা admin operation।
- `remove-stripe.ts` destructive, আর পুরোনো test payment history-র জন্যও migration/retention policy লাগবে। আলাদা অনুমোদন ছাড়া কোনো reset/delete script চালানো হবে না।

## ২. AI request ও billing path inventory

### Next.js app

| কাজ/পথ | বর্তমান metering ও charge |
|---|---|
| OpenRouter chat/embedding gateway | [gateway.ts](../../lib/ai/gateway.ts) quota check ও asynchronous [usage-logger.ts](../../lib/ai/usage-logger.ts) log করে; নিজে balance debit করে না। [ai-task.ts](../../lib/domain/ai-task.ts)-এ শুধু `chat`-এর `isCharged` true; embedding, prompt enhancement, translation, compare, text/product extraction, auto-train ও image search false। |
| Main chatbot Playground | [chat route](<../../app/api/chatbots/[chatbotId]/chat/route.ts>) n8n response-এর পরে [charge-usage.ts](../../lib/ai/charge-usage.ts) ডাকে, যদি `billingOk` না থাকে। |
| Website widget | [widget route](<../../app/api/widget/[key]/route.ts>) quota preflight করে, n8n-এ পাঠায়, পরে `billingOk` না থাকলে একই `chargeUsage()` চালায়। |
| Facebook/Instagram/WhatsApp customer replies | Repository-র n8n export-এ channel workflows [Core-AI-Brain.json](../n8n-JSON/Core-AI-Brain.json)-এ delegate করে। Core workflow-এর `Billing API` node `/api/internal/ai-usage` ডাকে; endpoint [ai-usage route](<../../app/api/internal/ai-usage/route.ts>) হয়ে `chargeUsage()` চালায়। [ai-quota route](<../../app/api/internal/ai-quota/route.ts>) fallback আছে; current [Automation-Gate.json](../n8n-JSON/Automation-Gate.json) `/api/automations/evaluate` ব্যবহার করে। |
| Inbox AI assist | [ai-assist route](<../../app/api/inbox/ai-assist/route.ts>) `callModel(task: "chat")` ব্যবহার করে; gateway log হয়, কিন্তু route-এ `chargeUsage()` নেই। এটি chat task হলেও merchant charge path নয়। |
| Model comparison | [compare route](<../../app/api/chatbots/[chatbotId]/compare/route.ts>) একাধিক model call করে; এই task policy-তে uncharged, তবে route নিজে fixed credit debit করে ও usage log ভাগ করে। |
| Prompt, translation, extraction, auto-train, embeddings | `callModel()`/`callEmbeddings()` ও usage log ব্যবহৃত হয়; বর্তমান task policy অনুযায়ী merchant debit হয় না। প্রধান callers: [auto-train.ts](../../lib/ai/auto-train.ts), [product-extract.ts](../../lib/ai/product-extract.ts), [translation.ts](../../lib/ai/translation.ts), [embeddings.ts](../../lib/ai/embeddings.ts), `enhance-prompt`, `translate-prompt`, `text-ingest` routes। |
| Audio transcription | [transcription.ts](../../lib/ai/transcription.ts) সরাসরি OpenRouter HTTP request করে; gateway quota, AIUsageLog ও charge path এড়িয়ে যায়। Route: [transcribe](<../../app/api/chatbots/[chatbotId]/transcribe/route.ts>)। |
| Automation Gate | [evaluate route](<../../app/api/automations/evaluate/route.ts>) n8n-এর rule/quota সিদ্ধান্ত দেয়; এটি নিজে LLM response তৈরি করে না। |

### n8n workflow ও provider coverage

- [Facebook-Integration.json](../n8n-JSON/Facebook-Integration.json), [Instagram-Integration.json](../n8n-JSON/Instagram-Integration.json), [WhatsApp-Integration.json](../n8n-JSON/WhatsApp-Integration.json) এবং [Web-Playground-Integration.json](../n8n-JSON/Web-Playground-Integration.json) Core AI workflow invoke করে।
- Core AI-তে OpenRouter AI Agent-এর পাশাপাশি direct Google Gemini Vision, audio transcription ও embedding HTTP nodes আছে। [Source-File-Upload.json](../n8n-JSON/Source-File-Upload.json)-এ Gemini PDF OCR আছে। এগুলোর provider-level cost/usage আলাদা করে Wallet-এ settle হয়—এমন প্রমাণ workflow export-এ নেই।
- Core AI `Format Response` character count থেকে `promptTokens`/`completionTokens` estimate করে এবং `tokensAreExact: false` পাঠায়। `llmCallCount` media থাকলে `2` হয়, কিন্তু individual provider generation/cost record নয়। `Billing API`-তে model ID ও estimated token যায়; OpenRouter-reported `usage.cost` নয়।
- Committed workflow export-গুলো repository-তে আছে; runtime n8n instance-এ deploy করা live workflow/version এই workspace থেকে যাচাই করা হয়নি। JSON export-এ কিছু host URL hard-coded, তাই staging rollout-এ environment-specific endpoint যাচাই বাধ্যতামূলক।

## ৩. Cost model ও বর্তমান সীমাবদ্ধতা

1. [model-pricing.ts](../../lib/ai/model-pricing.ts) OpenRouter model catalog-এর per-token rate snapshot/cache করে; [cost-calculator.ts](../../lib/ai/cost-calculator.ts) prompt/completion token দিয়ে USD/BDT estimate করে। `usage.cost` primary হিসেবে পড়ার adapter নেই।
2. `chargeUsage()` প্রথমে model/token cost গণনা করে, তারপর integer Credit balance conditional update করে; monetary BDT Wallet debit নয়। Main n8n charge response-এর পরে হয়, তাই reservation নেই।
3. [ai-quota.ts](../../lib/domain/ai-quota.ts)/[quota-guard.ts](../../lib/ai/quota-guard.ts) advisory preflight; concurrent requests reserve করে না এবং transient check failure fail-open হতে পারে।
4. `AIUsageLog`-এ provider cost এবং merchant debit আলাদা financial ledger হিসেবে থাকে না। Cost logger asynchronous/non-blocking; কিছু AI call charge ছাড়াই log হয়, আবার কিছু provider call log-ই হয় না।
5. n8n callback-এর `runId` execution-level; এক execution-এ একাধিক provider call থাকলে per-generation financial idempotency হিসেবে যথেষ্ট কি না আলাদাভাবে নির্ধারণ করতে হবে।

PAYG-তে অন্তর্ভুক্ত করার আগে প্রতিটি `AITask`, media provider call, background ingestion, automation, inbox assist, compare এবং widget/Playground call-এর policy নির্ধারণ করতে হবে—কোনটি customer-billable, কোনটি product feature-এর অংশ হলেও non-billable, এবং কোনটি admin/platform overhead।

## ৪. Baseline verification

| যাচাই | ফলাফল |
|---|---|
| `npx vitest run lib/services/eps.test.ts` | Passed — 1 file, 8 tests. `fetch` mocked; EPS sandbox-এ request হয়নি। |
| `npx vitest run lib/n8n/workflow-drift.test.ts` | Passed — 1 file, 58 tests. এটি repository workflow contract test; live n8n runtime test নয়। |
| EPS sandbox checkout/status end-to-end | **Passed** — Admin sandbox route-এ ৳১ checkout `200`; EPS sandbox initialize ও `CheckMerchantTransactionStatus` উভয়ই `200`; returned status `Success` থেকে normalized `complete`; শেষে `/admin/billing?eps_sandbox_result=complete`-এ redirect। কোনো production payment করা হয়নি। |

## ৫. Phase 1-এ যাওয়ার আগে নির্দিষ্ট সিদ্ধান্ত

নিচের billing policy-গুলো ব্যবহারকারী Phase 1 শুরুর আগে নিশ্চিত করেছেন; এগুলো আর open question নয়:

| Policy | নিশ্চিত সিদ্ধান্ত |
|---|---|
| Billable AI scope | Merchant-এর সব initiated AI calls billable; chat-এর পাশাপাশি inbox assist, playground/compare, embedding, transcription, prompt enhancement, auto-train, extraction এবং media/OCR-ও অন্তর্ভুক্ত। |
| Wallet ownership | প্রতি merchant/User-এর একটিমাত্র account-level wallet; তার সব workspace একই balance ব্যবহার করবে। |
| FX rate | Admin manual rate; প্রাথমিক `৳125/USD`। প্রত্যেক settlement-এ rate snapshot রাখতে হবে। |
| Markup | Default `5%`; Admin পরিবর্তন করতে পারবেন; অনুমোদিত সীমা `0–100%`; প্রতিটি settlement-এ snapshot রাখতে হবে। |
| Provider cost source | Actual provider cost থাকলে সেটি primary; exact cost না পেলে estimate charge করে `estimated` হিসেবে চিহ্নিত ও পরে reconcile করতে হবে। |
| Product access | সব channel/feature-এর tier/trial gate বাদ; তবে balance শূন্য, abuse protection, security ও operational rate limit আলাদা থাকবে। |
| Market/payment | Bangladesh only; BDT; EPS only; no trial; custom top-up minimum ৳50। |
| Refund | Refund domain থাকবে; EPS API নিশ্চিত না হওয়া পর্যন্ত manual EPS refund execution fallback, external confirmation ছাড়া `completed` নয়। |

Phase 2-এ যাচাই করতে হবে: repository-র n8n export live runtime-এর সঙ্গে version/URL মিলছে কি না এবং প্রতিটি direct provider/media call থেকে cost/usage reliably সংগ্রহ করা যায় কি না। এগুলো policy approval-এর blocker নয়; implementation/reconciliation acceptance-এর blocker।

EPS sandbox route-এর আগে Clerk Admin sign-in আবশ্যক ছিল। User Chrome-এ Admin হিসেবে নিজেই sign-in ও ৳১ test সম্পন্ন করেছেন; local app log-এ checkout, status verification এবং `complete` redirect নিশ্চিত হয়েছে। কোনো credential চাওয়া/পড়া হয়নি।

## ৬. Phase 0 verification record

- `npx vitest run lib/services/eps.test.ts` — ১ file, ৮ tests passed; mocked `fetch`, live EPS নয়।
- `npx vitest run lib/n8n/workflow-drift.test.ts` — ১ file, ৫৮ tests passed; repo workflow contract, live n8n runtime নয়।
- EPS sandbox checkout/status — user-performed ৳১ end-to-end test passed; production payment নয়।
