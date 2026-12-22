# ChatsFly Pay-as-you-go Wallet — Implementation Plan

**অবস্থা:** Phase 0–6 implementation ও database verification সম্পন্ন; Phase 7 legacy billing retirement-এর code ও অনুমোদিত migration সম্পন্ন; Phase 8 staging verification চলছে, rollout pending
**স্কোপ:** PAYG billing এখনও live নয়। Wallet, usage-review audit, low-balance alert ও legacy billing defaults migrations `ChatsFly`-এ প্রয়োগ করা হয়েছে। Feature flag off; Core-AI-Brain ও Source-File-Upload staging-এ published, কিন্তু কোনো live billable test হয়নি এবং কোনো data reset হয়নি।
**প্রাইমারি মার্কেট:** বাংলাদেশ
**প্রাইমারি মুদ্রা:** BDT
**অনলাইন পেমেন্ট:** EPS
**প্রাথমিক AI usage markup:** ৫% (Admin-নিয়ন্ত্রণযোগ্য)
**বাসা/অন্য workstation handoff:** [PAYG developer handoff](./pay-as-you-go-handoff.md)

---

## ১. অনুমোদিত ব্যবসায়িক সিদ্ধান্ত

| বিষয় | সিদ্ধান্ত |
|---|---|
| Billing model | Plan/Tier subscription বাদ; prepaid Pay-as-you-go Wallet |
| Top-up | মার্চেন্ট নিজের অঙ্ক দেবেন; সর্বনিম্ন ৳৫০ |
| Feature access | সব Feature ও Channel সবার জন্য উন্মুক্ত; Plan-ভিত্তিক chatbot/integration সীমা থাকবে না |
| Trial | থাকবে না; প্রয়োজন হলে ৳৫০ দিয়ে পরীক্ষা করা যাবে |
| Region | আপাতত শুধু বাংলাদেশ; Global/USD pricing ও checkout থাকবে না |
| Payment gateway | শুধু EPS |
| AI charge | OpenRouter/অন্যান্য provider-এর প্রকৃত usage cost-এর সঙ্গে Admin-নির্ধারিত markup |
| Markup default | ৫%; Admin ভবিষ্যতে পরিবর্তন করতে পারবেন |
| Merchant UI | AI Credit/Token সংখ্যা দেখানো হবে না; টাকা-ভিত্তিক Wallet, usage history ও আনুমানিক usage meter |
| Legacy test balance | পুরোনো Free/Bonus Credit ও Top-up বাস্তব customer balance নয়; নতুন মডেলে fresh start |
| Wallet refund | অব্যবহৃত paid Wallet balance ফেরতের অনুরোধ; EPS-এর মূল payment method-এ ফেরত দেওয়ার নীতি |
| AI billing correction | ভুল বা duplicate usage debit হলে Wallet ledger-এ correction credit |
| EPS refund execution | refund domain logic এখন provider-নিরপেক্ষ হবে; EPS API নিশ্চিত হলে adapter যোগ হবে। API না থাকলে Admin-এর manual EPS refund workflow হবে |

### গুরুত্বপূর্ণ পার্থক্য

- **Product access উন্মুক্ত** মানে Plan-ভিত্তিক সীমা থাকবে না। এটি abuse protection, request rate limit, security limit বা Wallet শেষ হলে AI call আটকানো বাদ দেয় না।
- **Credit/Token সংখ্যা গোপন** মানে আর্থিক লেনদেন গোপন নয়। মার্চেন্টকে Wallet-এ কত BDT আছে, কখন কত টাকা যোগ/ব্যয় হয়েছে এবং কোন ব্যবহারে কাটা হয়েছে—তা দেখতে দিতে হবে।
- ৫% এখানে **provider cost-এর ওপর markup**; “merchant charge-এর ৫% net margin” নয়। Gateway fee, tax, FX cost ও operational cost বাদে প্রকৃত net income কম হবে।

---

## ২. বর্তমান সিস্টেমের প্রাসঙ্গিক অবস্থা

বর্তমান subscription, region এবং infrastructure ধারণার সারাংশ [`project_analysis.md`](../../project_analysis.md)-এ আছে। তবে সেখানে UddoktaPay/Global-এর উল্লেখ আছে; বাস্তবায়নের সময় ওই নথিও নতুন সিদ্ধান্ত অনুযায়ী সংশোধন করতে হবে।

মূল কোড-অঞ্চল:

- Plan, Region অনুযায়ী মূল্য ও entitlement: [`lib/domain/plan-config.ts`](../../lib/domain/plan-config.ts)
- Dynamic Plan price, discount ও coupon: [`lib/domain/pricing-catalogue.ts`](../../lib/domain/pricing-catalogue.ts), [`lib/services/pricing-catalogue.ts`](../../lib/services/pricing-catalogue.ts)
- Fixed Plan/Top-up package: [`lib/domain/payment-packages.ts`](../../lib/domain/payment-packages.ts)
- বর্তমান Credit cost ও USD→BDT rate: [`lib/domain/credit-config.ts`](../../lib/domain/credit-config.ts), [`lib/ai/credit-resolver.ts`](../../lib/ai/credit-resolver.ts)
- OpenRouter model price snapshot: [`lib/ai/model-pricing.ts`](../../lib/ai/model-pricing.ts)
- Token থেকে provider cost: [`lib/ai/cost-calculator.ts`](../../lib/ai/cost-calculator.ts)
- AI usage debit: [`lib/ai/charge-usage.ts`](../../lib/ai/charge-usage.ts)
- n8n usage callback: [`app/api/internal/ai-usage/route.ts`](../../app/api/internal/ai-usage/route.ts)
- n8n AI quota preflight: [`app/api/internal/ai-quota/route.ts`](../../app/api/internal/ai-quota/route.ts)
- EPS checkout ও transaction verification: [`lib/services/eps.ts`](../../lib/services/eps.ts)
- Payment persistence: [`prisma/schema/billing.prisma`](../../prisma/schema/billing.prisma)
- Merchant usage response ও Plan/Credit summary: [`app/api/usage/route.ts`](../../app/api/usage/route.ts)
- বর্তমান Admin refund record flow: [`app/api/admin/billing/route.ts`](../../app/api/admin/billing/route.ts)

### বর্তমান architecture থেকে যে কাজগুলো সরাসরি হবে না

1. Merchant balance এখন integer Credit; এর মধ্যে Plan allowance, Top-up ও অন্য grant মিশে যেতে পারে। এটিকে BDT Wallet হিসেবে ব্যবহার করা যাবে না।
2. বর্তমান usage deduction model অনুযায়ী Credit কাটে; provider-এর USD cost শুধু analytics-এ হিসাব হয়।
3. AI model price snapshot থেকে token-ভিত্তিক খরচ হিসাব করা হয়। এটি provider-এর response-এ থাকা actual billed cost-এর বিকল্প নয়।
4. Next.js এবং n8n—দুই execution path থেকেই AI usage আসে। n8n customer-facing AI call-এ আলাদা OpenRouter credential ব্যবহার করে এবং usage callback-এর আগে Provider cost ইতোমধ্যে তৈরি হয়ে যায়।
5. বর্তমান preflight-এ concurrent call-এর জন্য monetary reservation নেই। একাধিক call একই Wallet balance দেখে একসাথে শুরু হতে পারে।
6. বর্তমান payment package তালিকা fixed। Merchant-নির্বাচিত যেকোনো amount, ৳৫০ minimum-সহ, আলাদা checkout validation চায়।
7. Plan entitlement শুধু pricing page-এ নয়; channel, E-Commerce, AI mode, chatbot/integration cap, downgrade, trial এবং usage summary-তেও ব্যবহৃত হয়।
8. বর্তমান Admin refund handler transaction-কে `refunded` বলে record করতে পারে, কিন্তু EPS-এ টাকা ফেরত পাঠায় না। নতুন Wallet refund flow এই record-only semantics পুনরায় ব্যবহার করবে না।

---

## ৩. লক্ষ্য Wallet ও আর্থিক হিসাব

### ৩.১ Wallet-এর মুদ্রা ও precision

- Merchant Wallet-এর একমাত্র currency হবে BDT।
- EPS top-up সফল ও server-side verified হওয়ার পর transaction-এর নির্দিষ্ট BDT amount Wallet-এ একবার যোগ হবে।
- Wallet-এ token বা AI Credit যোগ হবে না; টাকাই spendable balance।
- Database-এ monetary field `Float` নয়—PostgreSQL `NUMERIC`/Prisma `Decimal` বা সমমানের exact representation ব্যবহার করতে হবে।
- EPS payment amount পয়সা-নির্ভুলভাবে যাচাই হবে। Internal AI usage খুব ক্ষুদ্র হওয়ায় প্রতি call-এ শুধু ২ decimal-এ round করে ledger-এ জমা দিলে cumulative rounding error হতে পারে। Internal debit-এর precision ও customer-facing rounding policy আলাদাভাবে নির্ধারণ করতে হবে; UI-তে BDT সাধারণত দুই decimal-এ দেখানো যাবে।
- Frontend থেকে পাঠানো balance, exchange rate, provider cost, markup বা final charge কখনো বিশ্বাস করা যাবে না।

### ৩.২ Provider cost ও Merchant debit

প্রতি model call-এর জন্য:

```text
providerCostUsd = provider-reported actual cost
                 অথবা cost estimate, যখন actual cost পাওয়া যায় না

usageCostBdt = providerCostUsd × fxRateSnapshot
merchantDebitBdt = usageCostBdt × (1 + markupPercentSnapshot / 100)
platformGrossBdt = merchantDebitBdt - usageCostBdt
```

প্রাথমিক `markupPercentSnapshot = 5`। Admin markup বা FX rate বদলালে নতুন AI call-এ নতুন মান প্রযোজ্য হবে; পুরোনো ledger entry-র মান বদলাবে না।

উদাহরণ: `providerCostUsd = $0.001`, `fxRate = ৳125/USD`, markup ৫% হলে:

```text
provider cost      = ৳0.125
merchant debit     = ৳0.13125
ChatsFly gross     = ৳0.00625
```

এগুলো internal precision-এ হিসাব হবে; display rounding আলাদা।

### ৩.৩ Cost source ও confidence

Usage হিসাবের সঙ্গে নিচের provenance রাখতে হবে:

- `provider_reported`: OpenRouter response-এ actual `usage.cost` পাওয়া গেছে।
- `estimated`: actual cost না থাকায় model rate ও token details থেকে হিসাব।
- `reconciled`: পরে provider generation/usage record থেকে estimate সংশোধিত।
- `unbillable` বা `review_required`: usage record অসম্পূর্ণ/অসামঞ্জস্যপূর্ণ; Admin review প্রয়োজন।

OpenRouter documentation অনুযায়ী usage object-এ token details ও `cost` পাওয়া যেতে পারে। তাই actual `usage.cost`-কে অগ্রাধিকার দিতে হবে; model catalog pricing fallback/estimate হিসেবে থাকবে. Model-specific prompt/output rate, cached token, reasoning token, image/audio, provider surcharge, fallback, retry ও multi-call/tool loop-গুলোকে cost adapter support করতে হবে.

OpenRouter reference:

- [Usage Accounting](https://openrouter.ai/docs/cookbook/administration/usage-accounting)
- [Models catalog](https://openrouter.ai/docs/guides/overview/models)

অন্য AI provider যোগ হলে provider-specific response parsing একটি adapter-এ থাকবে; Wallet debit API provider-specific হবে না।

---

## ৪. Wallet ledger, reservation ও settlement

### ৪.১ প্রস্তাবিত data model

চূড়ান্ত Prisma নাম/code schema review-এ ঠিক হবে। প্রাথমিকভাবে প্রয়োজন:

1. **Wallet account** — user/workspace owner, BDT balance, reserved amount এবং concurrency-safe update-এর প্রয়োজনীয় metadata।
2. **Append-only Wallet ledger** — top-up, usage debit, reservation, release, correction credit, cash refund, admin adjustment; amount, event type, actor, reference, balance snapshot ও audit metadata।
3. **Usage settlement record** — AIUsageLog-এর সঙ্গে এক-এক/এক-থেকে-অনেক সম্পর্ক; provider, model, input/output/cached/reasoning usage, provider cost, FX snapshot, markup snapshot, billed BDT, source এবং idempotency key।
4. **Wallet reservation** — AI operation/run-এর জন্য reserved amount, expiry, state এবং unique idempotency key।
5. **Top-up funding allocation** — প্রতিটি paid top-up-এর unspent/refundable অংশ track করা, যাতে Admin কেবল paid এবং অব্যবহৃত অর্থ ফেরত দিতে পারেন; promotional বা manual goodwill balance cash-refundable না হয়।
6. **Refund request/execution** — requested amount, reason, review actor/time, reserve/debit reference, execution mode (`eps_api`/`manual_eps`), external reference, evidence, state ও failure information।
7. **Pricing settings audit** — markup, FX rate, effective time, editor এবং prior value।

Wallet account-এর balance দ্রুত পড়ার জন্য রাখা যেতে পারে; কিন্তু ledger হবে audit trail। Balance mutation এবং ledger entry একই database transaction-এ commit হবে।

### ৪.২ AI call lifecycle

```text
AI request
  → owner/workspace + wallet status যাচাই
  → conservative cost envelope reserve
  → Provider call
  → exact/estimated usage cost resolve
  → markup + FX snapshot নিয়ে settle
  → অতিরিক্ত reserve release
  → usage log + wallet ledger + analytics
```

নীতিমালা:

- `runId`-এর পাশাপাশি প্রতিটি provider generation/call-এ unique idempotency key থাকবে। একটি n8n execution-এর মধ্যে একাধিক model call হলে প্রত্যেক call আলাদাভাবে শনাক্ত হবে।
- Reservation ও settlement race-safe atomic database update হবে।
- n8n quota/preflight এবং Next.js gateway একই wallet billing service ব্যবহার করবে; rule দুটি জায়গায় আলাদা করে লেখা যাবে না।
- Wallet read/reservation fail হলে আর্থিক কারণে নতুন paid AI call **fail-closed** হবে। Merchant-কে retryable/low-balance response দিতে হবে; call চালিয়ে পরে bill বাদ পড়া গ্রহণযোগ্য নয়।
- Provider response না এলে কিন্তু call-এর খরচ হয়েছে কি না অনিশ্চিত হলে generation ID, reconciliation job/queue, Admin exception report রাখতে হবে; `0` cost ধরে চুপচাপ settle করা যাবে না।
- Reserve-র সর্বোচ্চ পরিমাণ model rate, input estimate, output token cap, retry/fallback budget ও agent-এ সম্ভাব্য call count বিবেচনা করে নির্ধারণ করতে হবে। অজানা বা অসীম budget-এ AI call শুরু করা যাবে না।
- User-এর spendable balance শূন্য হলে নতুন AI call বন্ধ হবে। Product feature অন্যথায় উন্মুক্ত থাকবে।

---

## ৫. EPS top-up flow

### ৫.১ Merchant flow

1. Merchant custom BDT amount লিখবেন।
2. Client-side UX ৳৫০ minimum দেখাবে, কিন্তু server-side Zod validation-ই চূড়ান্ত হবে।
3. Server authenticated merchant-এর জন্য pending `wallet_topup` transaction তৈরি করবে; amount, BDT currency, user, EPS merchant reference ও idempotency data সংরক্ষণ করবে।
4. EPS checkout-এ server-এর নির্ধারিত amount পাঠানো হবে।
5. Redirect বা client callback-কে payment success-এর প্রমাণ ধরা হবে না।
6. EPS status verification/IPN server-side-এ merchant reference, expected amount, BDT currency এবং terminal status মেলাবে।
7. সফল ও verified payment-এর পর এক database transaction-এ payment finalized হবে, top-up funding lot তৈরি হবে এবং Wallet ledger/balance একবারই বাড়বে।
8. Failed/cancelled/pending transaction কখনো Wallet বাড়াবে না।

### ৫.২ Payment নিরাপত্তা

- Arbitrary client amount দিয়ে existing fixed package grant করা যাবে না।
- ন্যূনতম ৳৫০; ব্যবহারকারীর চাহিদামতো top-up-এ আলাদা product maximum থাকবে না। EPS-এর নথিভুক্ত technical amount limit বা fraud/security control থাকলে সেটি আলাদা operational guardrail হবে—Plan/Tier limit নয় এবং UI-তে স্পষ্ট জানাতে হবে।
- duplicate webhook, double-click, repeated success redirect ও EPS verification retry—সব idempotent হতে হবে।
- Gateway amount mismatch হলে Wallet grant নয়; Payment issue queue-তে পাঠাতে হবে।
- `PaymentTransaction.amount`-এর বর্তমান `Float` design নতুন আর্থিক record-এ পুনর্বিবেচনা করে exact currency precision করতে হবে।
- EPS Sandbox এবং Production config পৃথক থাকবে; environment ও secret কখনো client bundle-এ যাবে না।

---

## ৬. Refund policy ও extensible execution

### ৬.১ ব্যবসায়িক নিয়ম

1. **অব্যবহৃত paid top-up:** Merchant refund request করতে পারবেন। সর্বোচ্চ refund হবে ওই paid top-up থেকে অবশিষ্ট, আগে refund না হওয়া eligible amount।
2. **AI usage-এ ভুল/duplicate debit:** এটি cash refund নয়; একই provider usage-এর বিরুদ্ধে Wallet correction credit দিতে হবে। Original debit ও correction দুটো ledger-এ থাকবে।
3. **ব্যবহৃত AI খরচ:** সাধারণত refund-যোগ্য নয়। ভুল billing, প্রমাণিত service failure, duplicate provider charge বা বাধ্যতামূলক আইনি কারণে Admin exception নিতে পারবেন।
4. **Pending/failed/duplicate payment:** Payment verified ও Wallet grant না হলে refund workflow নয়; duplicate paid transaction-এ Wallet grant বন্ধ রেখে original EPS transaction ফেরতের পথ দেখাতে হবে।
5. **Refund এবং Wallet spend race:** Refund অনুমোদনের সময় refundable অংশ reserve/debit হবে। Refund ব্যর্থ হলে কেবল একই idempotency reference-এ reserve ফেরত/rollback হবে।
6. **Partial refund:** cumulative successful refund কখনো eligible top-up amount অতিক্রম করবে না।
7. **Audit:** কে request করেছে, কে approve/reject করেছে, কত টাকা, কোন EPS transaction, execution mode, reference/evidence এবং completion time—সব immutableভাবে নথিভুক্ত হবে।

### ৬.২ State machine

```text
requested
  → rejected
  → approved
       → processing
            → completed
            → failed (Admin retry/review)
```

`completed` কেবল EPS API-র confirmed success অথবা Admin-এর verified manual refund evidence-এর পর হবে। শুধু DB-তে refund status বসানো মানে টাকা ফেরত দেওয়া নয়।

### ৬.৩ EPS adapter এবং Admin fallback

Provider-নিরপেক্ষ refund domain service/API তৈরি হবে—eligibility, amount validation, refundable balance reserve, state transitions, ledger mutation, notifications ও audit এর দায়িত্ব তার। টাকা ফেরত পাঠানোর অংশ আলাদা executor/adapter:

- **পরবর্তী সংযোজন:** EPS API documentation/merchant account থেকে refund endpoint, auth, idempotency, partial-refund ও status semantics নিশ্চিত হলে `EpsRefundExecutor` যোগ হবে।
- **Fallback:** EPS refund API না থাকলে Admin Billing-এ manual EPS refund action হবে। Admin EPS portal/bank process-এ refund সম্পন্ন করে external reference/notes/evidence যোগ করবেন; verification-এর পরেই state `completed` হবে।
- Manual mode-এ টাকা ফেরত না দিয়েই `completed` চাপা ঠেকাতে confirmation text, amount/reference validation, permission check ও audit trail দরকার।
- Refund execution failure-এ Wallet-এর refundable amount যেন হারিয়ে না যায় বা duplicate release না হয়—state transition transaction ও idempotency key দিয়ে নিয়ন্ত্রণ করতে হবে।

EPS checkout/status implementation [`lib/services/eps.ts`](../../lib/services/eps.ts)-এ আছে। স্থানীয় [`EPS_Payment` guides](../../EPS_Payment/)-এ refund API পাওয়া যায়নি; এটি API নেই—তার চূড়ান্ত প্রমাণ নয়। EPS merchant support/account থেকে confirmation implementation-এর আগে নিতে হবে।

---

## ৭. Tier, Trial, Region ও legacy logic অপসারণ

### ৭.১ Product entitlement

সব Channel/Feature খোলার সিদ্ধান্তের ভিত্তিতে:

- `planAllowsPlatform`, `planAllowsEcommerce`, chatbot/integration caps এবং Plan-based AI mode gate একে একে call-site audit করে সরাতে হবে বা নতুন non-tier policy-তে রূপান্তর করতে হবে।
- Admin suspension, authentication/ownership, security limits, platform health ও Wallet gate বজায় থাকবে।
- Admin UI-তে per-merchant ban/suspend বা abuse control আলাদা থাকবে; এগুলো paid tier নয়।
- AI Studio-র `Fast`/`Smart`/`Genius` preset শুধু model selection/UX থাকবে; pricing tier বা fixed credit cost হবে না।

### ৭.২ Trial ও recurring billing

- Trial start logic ও expired-trial processing বন্ধ/সরাতে হবে।
- Credit reset, subscription expiry, scheduled downgrade, annual/monthly billing, renewal reminder ও Plan receipt flow retire করতে হবে।
- `User.plan` বা পুরোনো fields সঙ্গে সঙ্গে drop না করে migration compatibility প্রয়োজন কি না যাচাই করতে হবে।
- Merchant profile/current plan screen, pricing page, payment page, usage meter, email, PDF/invoice, admin workspace ও analytics—সব জায়গার Plan language/logic তালিকাভুক্ত করে update করতে হবে.

### ৭.৩ Region/payment gateway simplification

- Region detection/UI-তে global pricing, USD display, language restriction based on Global, Global-only Plan සහ Global checkout assumptions সরাতে হবে।
- Unified charge router-কে EPS-only path-এ সরল করতে হবে।
- UddoktaPay routes, callbacks/webhooks, configs, env var docs, cron, services, tests ও n8n references—সব usage audit করে remove করতে হবে।
- Stripe-specific package/dependency/config থাকলে dependency manifest থেকে শুধু call-site audit ও test নিশ্চিত হওয়ার পর remove করতে হবে।
- EPS ছাড়া অন্য Gateway-এর data/history মুছে ফেলার scope নয়; old test rows-এর treatment নিচের migration policy অনুযায়ী হবে।
- Public pricing page-কে Plan card থেকে “Pay as you go / ৳৫০ থেকে Wallet top-up” তথ্যে রূপান্তর করতে হবে; কোনো USD/Global price display থাকবে না।

---

## ৮. Merchant ও Admin experience

### ৮.১ Merchant

- Merchant top-up form: যেকোনো বৈধ BDT amount, minimum ৳৫০, EPS checkout।
- Dashboard/usage page-এ exact BDT Wallet balance, recent deposits, AI usage spend, total spend by period/model/channel এবং ledger history।
- Token/Credit quantities ও hidden usage conversion প্রদর্শন নয়; কিন্তু প্রতিটি AI call/usage group-এ টাকা কাটা, model/task/channel, সময় এবং estimated/actual status দেখানো।
- Meter হবে অনুমানভিত্তিক runway—সাম্প্রতিক usage rate ও current Wallet দিয়ে “আনুমানিক কতদিন চলতে পারে”; স্পষ্টভাবে estimate হিসেবে চিহ্নিত। Token percentage বা Plan quota meter হবে না।
- Low-balance alert threshold এবং CTA: “Wallet top-up করুন”।
- Top-up, insufficient balance, refund status, provider-reported vs estimated cost-এর বাংলা/ইংরেজি string আলাদা locale JSON-এ রাখতে হবে।
- Trial, subscription renewal, Plan upgrade/downgrade ও top-up credit pack UI সরাতে হবে।

### ৮.২ Admin

- Global pricing dashboard-কে “Wallet & AI Usage Economics”-এ রূপান্তর।
- USD→BDT exchange rate ও initial markup ৫% edit; valid range, confirmation, audit log ও future-only effective time।
- Platform cost, merchant charge, gross markup revenue, gateway top-up, Wallet liability, refunds/corrections ও failed settlements আলাদা মেট্রিক।
- Workspace/user-এর Wallet ledger inspect, reason বাধ্যতামূলক adjustment, suspension ও usage anomaly review।
- Refund queue-তে eligibility, refundable balance, request amount, state, EPS/manual execution mode এবং audit evidence দেখানো।
- EPS refund adapter যোগ না হওয়া পর্যন্ত manual workflow স্পষ্টভাবে “EPS-এ manual refund করুন, তারপর evidence দিয়ে complete করুন” বলবে; record-only auto-success নয়।

---

## ৯. Pre-launch test data ও migration

Project context অনুযায়ী `dev` এবং `main` deployment—দুটিই pre-launch testing; production customer data হিসেবে এগুলো ধরে নেওয়া হবে না। তবু migration-এ data না দেখে blind delete/reset করা যাবে না।

1. Target database ও branch নিশ্চিত; VPS/Neon environment দুটো আলাদা করে যাচাই।
2. Schema change-এর আগে backup এবং Prisma diff review; `n8n_chat_histories`-এর মতো Prisma-বহির্ভূত table অক্ষত রাখতে হবে।
3. পুরোনো Plan/Credit test balance আর নতুন BDT Wallet-এর মধ্যে স্বয়ংক্রিয় conversion নয়; conversion rate/credit-এর আর্থিক মান নেই।
4. User-approved fresh-start policy অনুযায়ী test-only legacy allowance/package entitlement reset করা যাবে, তবে payment/usage/refund records audit ও regression test-এর জন্য সংরক্ষণ বা archive করতে হবে।
5. Historical `AIUsageLog`-এর provider cost analytics-এর জন্য রাখা যাবে; তাকে পুরোনো Wallet debit বলে গণ্য করা যাবে না।
6. EPS sandbox transaction এবং manual test grant স্পষ্ট test metadata-সহ আলাদা হবে।
7. Production deployment/public launch-এর আগে data-retention/reset script আলাদা approval ছাড়া চালানো যাবে না।

---

## ১০. ধারাবাহিক implementation phases

প্রতিটি phase আলাদা করে শেষ, যাচাই ও review হবে; মাঝপথে একসাথে legacy delete ও new billing live করা হবে না।

### Phase 0 — Baseline inventory ও business invariants

- সব Plan/Region/Gateway/Credit/Trial/Refund reference-এর call-site map তৈরি।
- সব AI call path—Next.js, n8n, embedding, prompt enhancement, auto-train, product extraction, comment/message, widget/playground—billable কিনা নির্ধারণ।
- EPS amount/status verification ও sandbox end-to-end baseline test।
- Legacy pricing docs ও `project_analysis.md`-এর বর্তমান তথ্য চিহ্নিত।

**Exit:** সব billable task, payment path ও Plan gate-এর inventory reviewed।

**অবস্থা: 🟦 সম্পন্ন** — [Phase 0 inventory](./pay-as-you-go-phase-0-inventory.md) নথিভুক্ত; EPS unit (৮টি) ও n8n workflow contract test (৫৮টি) পাস; Admin-এর মাধ্যমে ৳১ EPS sandbox checkout/status end-to-end সফল। Phase 1-এর আর্থিক policy defaults নিশ্চিত হলে schema/domain implementation শুরু হবে।

### Phase 1 — Wallet data model ও pure billing domain

- Wallet account/ledger/reservation/top-up allocation/refund state data model।
- Decimal currency helpers, min top-up validation, markup/FX snapshot, provider cost settlement এবং refund eligibility-র pure domain logic।
- Unique/idempotency constraints, transaction boundaries ও database migration।
- Unit test: rounding, ৫% markup, FX snapshot, insufficient funds, partial refund ও refund over-limit। Idempotency keys database unique constraints দিয়ে enforce হবে; duplicate callback/provider event-এর settlement behavior Phase 2-এর integration test-এ যাচাই হবে।

**Exit:** Prisma validate/migration diff নিরাপদ; finance rules network/DB-নির্ভর test ছাড়া যাচাইযোগ্য।

**অবস্থা: 🟦 সম্পন্ন** — [Wallet schema](../../prisma/schema/billing.prisma), [Decimal billing rules](../../lib/domain/wallet-billing.ts), [focused tests](../../lib/domain/wallet-billing.test.ts) এবং additive [SQL migration](../../prisma/migrations/20261221151903_payg_wallet_billing/migration.sql) তৈরি ও যাচাই করা হয়েছে। Schema-তে BDT-তে ৮ decimal ও USD cost-এ ১২ decimal precision, available/reserved balance, per-generation funding attribution, idempotency unique constraints এবং refund/pricing audit আছে। Focused tests-এ minimum top-up, precision, FX/markup, insufficient balance, refund eligibility, partial/full refund ও over-limit যাচাই হয়। Phase 2-এ existing schema যাচাই করে `ChatsFly`-এর migration history baseline করা হয়েছে এবং additive migration প্রয়োগ করা হয়েছে; legacy balance বা payment data reset/translate করা হয়নি।

### Phase 2 — Central usage metering & settlement

- Provider cost adapter: OpenRouter actual `usage.cost`-কে primary; model snapshot/token details fallback।
- Cost provenance, cached/reasoning tokens, retries/fallback ও multi-call settlement।
- Next.js এবং n8n উভয়ের জন্য একই `reserve → settle/release` service।
- n8n payload/API/workflow contract update ও versioned rollout।
- Insufficient balance, stale pricing, missing usage, callback retry এবং concurrency test।

**Exit:** duplicate call double-bill করে না; Wallet negative হয় না; provider cost ও merchant debit আলাদা।

**অবস্থা: 🟦 সম্পন্ন (integration ও database verification)** — Decimal provider-cost resolver, row-locked Wallet reserve/settle service, feature-flagged Next.js AI metering এবং internal OpenAI-compatible Wallet Gateway যোগ হয়েছে। Gateway chat completions ও embeddings reserve→provider→settle করে; n8n-এর local `Core-AI-Brain` ও `Source-File-Upload` exports-এ chat, vision/audio, PDF OCR ও embedding calls gateway-তে নেওয়া হয়েছে। `ChatsFly`-এ migration history baseline করে missing SQL-only migration এবং PAYG migration প্রয়োগ করা হয়েছে; ৭টি database integration test concurrency, replay, reported/estimated cost, insufficient funds, partial settlement ও release যাচাই করেছে। Wallet flag default-off; legacy metering callback duplicate credit charge এড়াতে `billingMode: wallet_gateway` contract ব্যবহার করে। Workflow live instance-এ import/publish করা হয়নি; feature enablement ও rollout Phase 3 funding এবং credentials/host প্রস্তুত হওয়ার পরের কাজ। Ambiguous usage/over-reservation review-required হিসেবে hold হয়; Admin manual review UI Phase 5-এর scope।

### Phase 3 — EPS custom Wallet top-up

- ৳৫০ minimum-সহ custom amount API/UI।
- Pending transaction, EPS init, transaction verification/IPN, amount match ও exactly-once Wallet credit।
- Client tampering, duplicate webhook, failed/cancelled payment, over/underpaid amount এবং repeated redirects test।
- Payment history ও receipt-কে subscription নয়, Wallet top-up হিসেবে দেখানো।

**Exit:** Verified EPS payment ছাড়া Wallet বাড়ে না; সফল payment কেবল একবার grant হয়।

**অবস্থা: 🟦 সম্পন্ন (database verification সহ)** — custom BDT top-up, EPS verification/IPN, exactly-once Wallet credit, history/receipt এবং amount mismatch/idempotency test আছে। `ChatsFly` integration suite-এ top-up verification পাস করেছে। PAYG cutover এখনো হয়নি।

### Phase 4 — Refund domain ও manual-ready execution

- Merchant refund request, eligibility ও paid-top-up refundable balance calculation।
- Refund reserve/debit, approve/reject, processing/completed/failed state machine।
- Wallet charge correction ও refund-কে আলাদা ledger event করা।
- Gateway-neutral executor contract এবং EPS/manual execution mode।
- API capability confirm না হওয়া পর্যন্ত EPS adapter deferred; Admin manual option fallback হিসাবে পরিকল্পিত।
- Double request, partial/full refund, failed manual attempt, retry/idempotency ও available-balance race test।

**Exit:** refund status কখনো external/manual confirmation ছাড়া completed হয় না; same deposit twice refund করা অসম্ভব।

**অবস্থা: 🟦 সম্পন্ন (database verification সহ)** — eligibility, reserve/state transitions, correction ledger এবং manual EPS execution যাচাই করা হয়েছে। Refund completion ও failed-refund balance restore-এর focused DB tests এবং পূর্ণ Wallet integration suite পাস করেছে।

### Phase 5 — Admin economics & reconciliation

- Markup/FX controls, validation/audit history, defaults ও effective-time semantics।
- Wallet liability, provider spend, gross earnings, refund/correction এবং cost-source dashboard।
- Unreconciled/estimated billing report ও manual review flow।
- Admin ledger inspection/adjustment/suspension controls।

**Exit:** Admin expected revenue, actual provider cost ও Wallet liability reconcile করতে পারেন।

**অবস্থা: 🟦 সম্পন্ন (migration ও database verification সহ)** — Admin economics, pricing revisions, usage review/audit, wallet adjustment/suspension এবং ledger UI যাচাই করা হয়েছে। `20261222120000_payg_usage_review_audit` migration `ChatsFly`-এ প্রয়োগ হয়েছে; Wallet DB integration suite পাস করেছে।

### Phase 6 — Merchant UI, localization ও communication

- Plan/credit quota UI থেকে Wallet balance, money history, usage spend, runway meter ও top-up entrypoint।
- Bengali ও English locale JSON।
- Invoice/receipt, email, alerts, refund request/response, settings, usage ও navigation update।
- পাঁচ দিনের runway threshold-এ Wallet low-balance email/in-app alert, recovery-তে alert reset, Wallet top-up CTA এবং channel preferences।
- Verified EPS top-up receipt ও refund status email/in-app notification; preferences API-তে strict key/type validation।
- Light/dark ও responsive validation।

**Exit:** UI কোনো Plan quota বা AI Credit/token সংখ্যা দাবি করে না; টাকা-ভিত্তিক হিসাব স্পষ্ট।

**অবস্থা: 🟦 সম্পন্ন (targeted UI/API/DB checks সহ)** — merchant Wallet balance, history, usage spend/runway, top-up/refund entry points, low-balance CTA/alerts, channel preferences এবং Bengali/English communication যোগ হয়েছে। Alert policy unit tests 2/2 ও Wallet database integration suite 16/16 পাস করেছে; light/dark browser-level visual QA Phase 8 cutover checklist-এ থাকবে।

### Phase 7 — Plan/Trial/Region/Gateway retirement

- Plan-ভিত্তিক feature gate/limit remove; product access Wallet balance-এর সঙ্গে গুলিয়ে না ফেলা।
- Trial, credit-reset cron, expiry/downgrade এবং subscription invoice write paths retire; historical account/payment data অক্ষত রাখা।
- Public pricing BDT Wallet-only; EPS ছাড়া পুরোনো payment write paths retire।
- Admin legacy billing mutations `410 LEGACY_BILLING_RETIRED`; legacy invoice read-only।
- Referral tracking/reward paths retire; referral history account export-এ সংরক্ষিত।
- n8n AI provider calls local workflow exports-এ Wallet Gateway-তে route; live workflows publish করা Phase 8-এর অনুমোদিত cutover।
- Admin workspace economics এবং AI observability settled Wallet usage থেকে billed amount/markup দেখায়; AI provider cost আলাদা metric।
- `project_analysis.md`, handoff ও সরাসরি সম্পর্কিত docs update।

**Exit:** customer/admin-এর reachable checkout বা AI billing path legacy Plan/Credit billing ব্যবহার করে না; disabled Wallet flag বা authorization ব্যর্থ হলে AI fail-closed; historical financial records delete/reset হয় না।

**অবস্থা: 🟦 code ও অনুমোদিত migration সম্পন্ন** — public pricing, merchant billing UI/API, legacy Admin billing writes, trial/reset/downgrade cron routes, old EPS sandbox routes এবং referral tracking retire করা হয়েছে। Admin finance ও observability এখন settled Wallet billing দেখায়; plan price আর revenue proxy নয়। Region cookie ভাষা/localization-এর জন্য রাখা হয়েছে, pricing-এর জন্য নয়। `20261222120002_retire_legacy_billing_defaults` migration ব্যবহারকারীর স্পষ্ট অনুমোদনে `ChatsFly`-এ প্রয়োগ করা হয়েছে; এটি শুধু column defaults বদলায়, বিদ্যমান row নয়। Wallet feature flag off, active n8n workflows অপরিবর্তিত এবং কোনো billing history reset করা হয়নি।

### Phase 8 — Cutover, monitoring ও rollout

- Dev branch/database-এ backup নিয়ে migration rehearsal।
- EPS Sandbox, test merchant, n8n real workflow staging, low-balance, refund manual fallback end-to-end test।
- Feature flag/controlled rollout; legacy billing writes ও PAYG writes একসাথে চালিয়ে double-charge নয়।
- Error/settlement metrics, rollback switch, reconciliation runbook ও EPS support escalation নথিবদ্ধ।
- User-এর নির্দেশ ছাড়া কোনো push/deploy নয়।

**Exit:** smoke test ও financial reconciliation pass; user অনুমোদন ছাড়া live cutover নয়।

**অবস্থা: 🟨 Phase 8 staging verification চলছে; rollout pending** — Wallet database integration-এর ১৬, workflow contract-এর ৭ এবং Gateway route-এর ৩টি distinct focused test পাস করেছে; `prisma migrate status --schema=prisma/schema`-এ ২১টি migration applied এবং database up to date। Public `/pricing` ও `/api/pricing/payg` smoke check, Light/Dark এবং 375px/1440px layout QA সফল। EPS Sandbox-এর BDT 500 payment, funding lot ও ledger মিলে গেছে। বর্তমানে authenticated Admin Billing ও merchant `/dashboard/usage` UI-তে BDT 500 available, BDT 0 reserved এবং BDT 0 AI spend দেখা যাচ্ছে; `GET /api/wallet/usage` HTTP 200 দেয়। ব্যবহারকারীর staging n8n credential test সফল; তবে এটি শুধু authenticated `GET /models` handshake, বাস্তব provider call বা billing নয়। `Core-AI-Brain` ও `Source-File-Upload` staging-এ published; Gateway URLs dev host-এ ঠিক করা হয়েছে এবং Source text splitter configuration সংশোধন করা হয়েছে। Publish-এর পর কোনো workflow execution নেই। `payg_wallet_billing`-কে শুধু `staging` ও Trendirect workspace-এ সীমিত করে অল্প সময়ের জন্য enable করার পর Playground prompt HTTP 503 (`Wallet billing is not enabled yet.`) দিয়েছে। Chat route-এর flag guard n8n call-এর আগে চলে; ফলে n8n/provider execution বা charge হয়নি। Flag সঙ্গে সঙ্গে off করে read-only Admin API-তে `enabled: false` যাচাই করা হয়েছে; environment/workspace allowlist অপরিবর্তিত। Request-এ staging-only flag কার্যকর না হওয়ার সম্ভাব্য কারণ dev runtime-এ `APP_ENV` staging নয় (production build-এ অনুপস্থিত/অবৈধ `APP_ENV` হলে `production` fallback হয়) অথবা agent-এর effective workspace ID allowlist-এর সঙ্গে না মেলা। Flag production-এ broaden না করে এগুলো আগে নিশ্চিত করতে হবে। Admin health page PostgreSQL online দেখালেও n8n engine offline; n8n integration-এ workflows active/published—এই reachability discrepancy-ও অমীমাংসিত। Live AI settlement/ledger reconciliation, source ingestion/embedding, low-balance ও refund test বাকি। Pre-migration backup/rehearsal অনুপস্থিত; এটি rollout exception, পরবর্তী schema migration-এর আগে isolated rehearsal বাধ্যতামূলক। Monitoring/rollback runbook [handoff](./pay-as-you-go-handoff.md)-এ আছে।

---

## ১১. যাচাই ও acceptance criteria

### Accounting correctness

- প্রতি EPS payment-এর Wallet credit payment amount-এর সমান, একবারই।
- প্রতি AI call-এর usage ledger-এ provider cost, FX snapshot, markup snapshot ও merchant debit আছে।
- `providerCost × FX × (1 + markup)`-এর প্রত্যাশিত precision অনুযায়ী debit।
- Platform gross earning = merchant debit − provider cost converted at the same FX snapshot।
- Wallet balance = verified funding + correction/admin credits − usage/refund debits; reservation spendable balance থেকে বাদ।
- Refund total paid top-up-এর অব্যবহৃত refundable amount অতিক্রম করে না।
- Historical row-র FX/markup বদলালে পুরোনো merchant debit বা earnings বদলায় না।

### Reliability/security

- Concurrent request, webhook replay, callback replay, repeated refund action idempotent।
- Wallet balance negative হয় না; reservation failure-এ Provider call শুরু হয় না।
- EPS success redirect একা payment grant করতে পারে না।
- Client-supplied userId, amount, FX, provider cost বা markup দিয়ে অন্য account-এ credit/debit সম্ভব নয়।
- AI call path বাদ পড়ে যায়নি—web, Messenger, Instagram, WhatsApp, embeddings, automation, playground, widget—প্রতিটি path-এ billing বা explicit non-billable policy test।
- Provider usage missing হলে তা `estimated`/`review_required` হিসেবে স্পষ্ট; নিঃশব্দে free নয়।

### Project QA

পরিবর্তনের পর repo নির্দেশিকা অনুযায়ী:

```text
npx prisma validate --schema=prisma/schema
npx vitest run
npm run lint
npx tsc --noEmit
npm run dev
```

প্রয়োজনে targeted tests আগে, তারপর পূর্ণ suite; development server readiness-ও যাচাই করতে হবে। EPS/n8n live-like end-to-end পরীক্ষা external configuration থাকলেই হবে; test না হলে সেটি আলাদাভাবে report করতে হবে।

---

## ১২. প্রধান ঝুঁকি ও প্রতিকার

| ঝুঁকি | প্রতিকার |
|---|---|
| AI cost ঠিকমতো settle হওয়ার আগে Provider খরচ হয়ে যাওয়া | Conservative reservation, output/call cap, idempotent settle |
| n8n call/callback বাদ পড়া বা delayed | Versioned contract, provider generation ID, reconciliation queue/report |
| stale/missing model pricing | Provider-reported cost primary; snapshot age/provenance; unknown model-এ safe block/review |
| BDT/USD rate পরিবর্তনে পুরোনো হিসাব drift | Per-usage FX snapshot; historical row পুনর্গণনা নয় |
| `Float` rounding ও ছোট usage হারিয়ে যাওয়া | Exact Decimal internal ledger; display rounding শুধু UI-তে |
| পেমেন্ট/ওয়েবহুক replay | Unique provider reference, atomic grant claim, ledger idempotency |
| refund অনুমোদন ও spend একসাথে হওয়া | Refund reserve/debit first; state transition atomic |
| EPS refund API অনুপস্থিত | API-neutral refund service; manual Admin execution fallback |
| Plan সরানোর পরেও কিছু Feature route-এ lock থাকা | Phase 0 call-site inventory + tests; প্রতিটি entitlement boundary audit |
| pre-launch test data ভুল করে মুছে যাওয়া | Database confirmation, backup, diff review; audit ledger archive |
| unlimited product access থেকে abuse/খরচ | Product tier limit নয়; authentication, wallet gate, rate limit, concurrency caps ও Admin suspension |

---

## ১৩. বাস্তবায়নের আগে বাহ্যিকভাবে নিশ্চিত করতে হবে

1. EPS merchant support/account manager থেকে refund support লিখিতভাবে নিশ্চিত করা: API আছে কি না, partial refund, refund reference/status lookup, idempotency ও settlement time।
2. EPS fee, settlement delay, cancellation/chargeback process এবং manual portal refund-এর evidence কীভাবে পাওয়া যায়।
3. Admin markup range/maximum (প্রাথমিক মান ৫% নিশ্চিত; configurable bounds implementation-এর আগে নির্ধারণ)।
4. USD→BDT rate কে সেট করবে, refresh frequency ও fallback policy।
5. Refund request-এর সময়সীমা, minimum refundable amount ও manual Admin approval role policy—চূড়ান্ত Terms of Service/আইনি review-সহ।
6. EPS-এর fee, tax/VAT ও refund fee Merchant price-এর মধ্যে pass-through হবে কি না। এগুলো ৫% AI markup-এর সঙ্গে গোপনে মেশানো হবে না।

---

## ১৪. এই ডকুমেন্টের বাইরে

- এই পরিকল্পনা নিজে কোনো database migration, API/UI code, payment secret/config, live EPS refund বা n8n workflow পরিবর্তন করে না।
- “সব feature open” সিদ্ধান্তের বাইরে নতুন usage-based feature price, non-AI metering, ad-hoc AI-credit conversion বা subscription tier পুনরায় যোগ করা স্কোপে নেই।
- EPS refund capability নিশ্চিত না হওয়া পর্যন্ত API adapter implementation ইচ্ছাকৃতভাবে স্থগিত; business refund ledger/state logic ও manual fallback design বাদ নয়।
- Legacy test data reset production-like database-এ স্বয়ংক্রিয়ভাবে চালানো যাবে না; লক্ষ্য database ও backup নিশ্চিত করতে হবে।
