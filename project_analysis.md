# 🔍 ChatsFly — প্রজেক্ট আর্কিটেকচার, ইনফ্রাস্ট্রাকচার ও বর্তমান স্ট্যাটাস গাইডলাইন

> **ডকুমেন্ট পরিচিতি:** এই ফাইলে ChatsFly প্রজেক্টের সম্পূর্ণ আর্কিটেকচার, Hostinger VPS + Coolify ইনফ্রাস্ট্রাকচার, ব্রাঞ্চিং, সাবডোমেইন রাউটিং (`proxy.ts`) এবং ফিচারসমূহের বিবরণ দেওয়া আছে। ডেভেলপমেন্ট ও কোডিং নির্দেশিকার জন্য দেখুন [AGENTS.md](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/AGENTS.md)।

---

## ১. 🌟 প্রজেক্ট ওভারভিউ ও বিজনেস মডেল

**ChatsFly** একটি **AI-driven Omnichannel Customer Support ও Commerce Automation SaaS প্ল্যাটফর্ম**। এটি মূলত ছোট ও মাঝারি ব্যবসাগুলোর (SMBs) জন্য তৈরি, যাতে তারা Facebook Messenger, WhatsApp, Instagram এবং নিজস্ব Website Widget-এ ২৪/৭ অটোমেটেড কাস্টমার সাপোর্ট, অর্ডার ম্যানেজমেন্ট ও CRM পরিচালনা করতে পারে।

### মূল ফিচারসমূহ:
1. **Omnichannel Messaging & Live Inbox:** Facebook, WhatsApp, Instagram এবং Website Widget-এর চ্যাট এক জায়গায় (`Inbox`) ম্যানেজ করা এবং প্রয়োজনে AI থেকে Manual হ্যান্ডঅফ করা।
2. **AI Agents & RAG (Knowledge Base):** PDF, DOCX, Spreadsheet, Website URL ও সরাসরি টেক্সট থেকে কন্টেন্ট ইনজেস্ট করে Vector Embedding (`pgvector`) এবং Semantic Search-এর মাধ্যমে নিখুঁত উত্তর প্রদান।
3. **E-Commerce, Courier & CRM:** ড্যাশবোর্ডের ভেতরেই Products, Orders, Discounts, Courier ইন্টিগ্রেশন, Contacts, Leads, Deals, Tasks এবং কাস্টম Business Records ম্যানেজমেন্ট।
4. **Automations & Hybrid n8n Backend:** Next.js UI, Auth, Billing এবং Core API হ্যান্ডেল করে; পাশাপাশি ভারী ওয়ার্কফ্লো, মেসেজ রিলে ও ফাইল ইনজেশন **n8n** ওয়েবহুক ও ইন্টারনাল API-এর মাধ্যমে পরিচালিত হয়।
5. **Billing & Regional Logic (PAYG migration in progress):**
   - **Target billing:** account-level BDT Wallet, EPS top-ups, and usage-based AI charges; no subscription, trial, or credit-pack pricing. The PAYG feature flag remains off until the rollout phase is approved.
   - **Phase 7 billing status:** customer-facing billing is BDT Wallet + EPS only; subscription/credit checkout, trial/reset/downgrade jobs, legacy Admin billing writes, and referral tracking are retired. Historical plan, credit, payment, referral and region data remain for records/exports. The Phase 7 database-default migration is still unapplied; keep the Wallet flag off pending approved Phase 8 rollout.
   - **Language:** Bengali and English remain supported; language selection is separate from billing region.

---

## ২. 📦 টেকনোলজি স্ট্যাক (Current Verified Stack)

| স্তর | প্রযুক্তি ও ভার্সন |
| :--- | :--- |
| **Framework** | Next.js `16.2.4` (App Router, `output: "standalone"`) |
| **UI & Language** | React `19.2.4`, TypeScript `5` (Strict Mode) |
| **Styling & UI** | Tailwind CSS `v4` (CSS Variables), shadcn/ui, Framer Motion `12.x`, Lucide Icons |
| **Auth & RBAC** | Clerk (`@clerk/nextjs` `v7.2.7`) + Prisma User Role Sync |
| **Database & ORM** | PostgreSQL (`PGVector 18` VPS-এ / Neon fallback) + Prisma `7.8.0` (`@prisma/adapter-pg`, `@prisma/adapter-neon`) |
| **AI & RAG** | OpenAI SDK + OpenRouter API, LangChain TextSplitters (`pgvector` + `pg_trgm`) |
| **Storage & Email** | Cloudinary (`cloudinary`), Resend (`resend`) |
| **Payment** | EPS for PAYG Wallet funding; legacy gateway write paths are retired, historical transaction records are retained |
| **i18n & State** | `i18next` + `react-i18next` (`public/locales/{en,bn}/*.json`), Zustand `v5`, Zod `v4` |
| **Testing** | Vitest `4.1.11` |

---

## ৩. 🖥️ Hostinger VPS, Coolify, Database ও সিকিউরিটি সেটাপ

পুরো প্ল্যাটফর্মটি **Hostinger VPS**-এ **Coolify** দিয়ে self-host করা হয়েছে। বর্তমানে দুইটি Coolify deployment-ই pre-launch development/testing-এর জন্য; কোনোটি এখনো public production service নয়। নিচে তাদের branch, domain ও database mapping দেওয়া হলো:

### ৩.১ Coolify ডিপ্লয়মেন্ট আর্কিটেকচার
একই Hostinger VPS-এ Docker-এর (`Dockerfile`, `node:22-alpine`, Port `3000`, `curl` healthcheck) মাধ্যমে দুটি আলাদা Coolify Application চালানো হচ্ছে:

| Coolify অ্যাপ্লিকেশন | Git ব্রাঞ্চ | ডোমেইন / সাবডোমেইন | কানেক্টেড ডেটাবেজ | উদ্দেশ্য |
| :--- | :--- | :--- | :--- | :--- |
| **ChatsFly (Live)** | `main` | `chatsfly.com`, `app.chatsfly.com`, `cfhq.chatsfly.com` | `ChatsFly` | Pre-launch test deployment; public production চালু হয়নি |
| **ChatsFly (Dev)** | `dev` | `dev.chatsfly.com` | `ChatsFly_dev` | Development/staging testing; আলাদা database |

> **গুরুত্বপূর্ণ:** `Dockerfile` বিল্ডের সময় `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` ইত্যাদি build-time `ARG` হিসেবে গ্রহণ করে, `npx prisma generate --schema=prisma/schema` চালায় এবং `.next/standalone` আউটপুট তৈরি করে। ডেটাবেজ স্টাটিক বিল্ডের সময় ব্যবহার না হলে dummy fallback (`DATABASE_URL`, `RESEND_API_KEY`) ব্যবহার করে বিল্ড নিরাপদ রাখা হয়েছে।
>
> **VPS resource note (2026-12-13):** দুই deployment, Coolify, PostgreSQL, Redis ও n8n একই 8 GB VPS resource ভাগ করে। Hostinger usage screenshot ও kernel log-এ deployment চলাকালে RAM/CPU saturation এবং OOM-kill দেখা গিয়েছিল; `n8n` ও `next-server` process-ও ওই সময়ে kill হয়েছিল। একই সময়ে দুইটি app build না চালিয়ে deployment sequential রাখুন। `feature/low-memory-vps-build` branch-এ Next build parallelism 2-এ সীমিত করার ও redundant Prisma generation সরানোর change আছে; এই branch merge/deploy না হওয়া পর্যন্ত `dev`/`main`-এর config-এ তা আছে ধরে নেবেন না।

### ৩.২ PostgreSQL (PGVector 18) ও ডেটাবেজ আইসোলেশন
VPS-এর RAM সাশ্রয় করতে একই **PGVector 18** PostgreSQL কন্টেইনারের ভেতর দুটি সম্পূর্ণ আলাদা ডেটাবেজ রাখা হয়েছে:
1. **`ChatsFly`** — `main`-connected deployment-এর database; বর্তমানে pre-launch testing-এর জন্য, production customer data নয়।
2. **`ChatsFly_dev`** — Development/staging database (সব টেবিল পুশ এবং প্ল্যাটফর্ম সিড করা হয়েছে)।

- উভয় ডেটাবেজে `vector` এবং `pg_trgm` এক্সটেনশন সক্রিয় আছে।
- Prisma schema-টি [prisma.config.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/prisma.config.ts) এবং [prisma/schema/](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/prisma/schema) ডিরেক্টরির একাধিক ফাইলে বিভক্ত, যেখানে **৯টি PostgreSQL Schema** রয়েছে:
  `public`, `app_auth`, `chatbot`, `ecommerce`, `courier`, `billing`, `admin`, `automation`, `crm`।
- [lib/core/db.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/lib/core/db.ts) স্বয়ংক্রিয়ভাবে `DATABASE_URL` চেক করে: `neon.tech` হলে `PrismaNeon` অ্যাডাপ্টার এবং VPS PostgreSQL হলে `PrismaPg` অ্যাডাপ্টার ব্যবহার করে।

### ৩.৩ ফায়ারওয়াল ও TablePlus SSH Tunnel সিকিউরিটি
- **Hostinger Cloud Firewall:** VPS-এ শুধুমাত্র `TCP 22` (SSH), `TCP 80` (HTTP), এবং `TCP 443` (HTTPS) পোর্ট ওপেন রাখা হয়েছে। বাকি সব পোর্ট (যেমন `5432`) পাবলিক ইন্টারনেট থেকে সম্পূর্ণ **Drop** করা।
- **ডাটাবেজ অ্যাক্সেস (TablePlus):** পাবলিক পোর্ট ব্লক থাকায় সরাসরি IP দিয়ে DB-তে ঢোকা যায় না। ডেটাবেজ দেখার বা ম্যানেজ করার জন্য **TablePlus-এ "Over SSH" (SSH Tunnel)** ব্যবহার করা হয় — প্রথমে VPS-এ Port `22` দিয়ে SSH কানেক্ট হয়, এরপর ভেতর থেকে `127.0.0.1:5432` হয়ে `ChatsFly` ও `ChatsFly_dev` উভয় ডেটাবেজে নিরাপদভাবে কানেক্ট হয়। (Coolify DB-তে TCP Proxy চালু থাকলেও Hostinger Firewall বাইরের রিকোয়েস্ট ব্লক করে রাখে এবং VPS-এ বাড়তি কোনো `nodejs`/`npm`/`prisma` CLI ইন্সটল নেই)।

### ৩.৪ Security Headers & HTTPS
[next.config.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/next.config.ts)-এ প্রোডাকশনের জন্য নিচের সিকিউরিটি হেডার এনফোর্স করা আছে:
- `Strict-Transport-Security`: `max-age=31536000; includeSubDomains; preload`
- `X-Content-Type-Options`: `nosniff`
- `X-Frame-Options`: `SAMEORIGIN`
- `Referrer-Policy`: `strict-origin-when-cross-origin`

---

## ৪. 🌿 Git ব্রাঞ্চিং ও ডিপ্লয়মেন্ট ওয়ার্কফ্লো

> **বর্তমান অবস্থা:** `main` হলো intended production release mapping, কিন্তু এখনো public production launch হয়নি। Coolify-র `ChatsFly (Live)` নামটি resource label—live customer traffic থাকার প্রমাণ নয়।

1. **`dev` ব্রাঞ্চ:** প্রাইমারি development/staging branch। নতুন feature `dev` থেকে feature branch-এ তৈরি করে PR দিয়ে `dev`-এ merge করতে হয়। `dev` update হলে Coolify-এর **ChatsFly (Dev)** (`dev.chatsfly.com`) deployment update হয়।
2. **`main` ব্রাঞ্চ:** intended release/production branch; বর্তমানে connected **ChatsFly (Live)**-ও pre-launch test deployment, public production নয়। `dev`-এ feature test ও verify করার পর GitHub-এ **Pull Request (PR)**-এর মাধ্যমে `dev` ➔ `main` merge হয়। `main` update হলে **ChatsFly (Live)** (`chatsfly.com`, `app.`, `cfhq.`) deployment update হয়।
3. **Strict No-Auto-Push Rule ([AGENTS.md](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/AGENTS.md)):** কোনো AI Agent কাজ বা টেস্ট শেষে **কখনোই নিজ থেকে `git push` চালাবে না**। সবসময় লোকালি কমিট করে ইউজারকে জানাবে; ইউজার নিজে পুশ করবেন অথবা স্পষ্ট নির্দেশ দিলে পুশ করা যাবে।

4. **Branch Taxonomy ও Environment Rule:**
   - `main` = intended production release branch (protected, PR-only; current deployment pre-launch testing), `dev` = staging/integration (protected, সবসময় deployable)।
   - `feature/<name>` — `dev` থেকে; অসম্পূর্ণ কাজ এখানে থাকে, `dev`-এ জমে না। `hotfix/<name>` — `main` থেকে; `main`-এ PR তারপর `dev`-এ back-merge।
   - **Branch by task, not by environment:** environment-ভিত্তিক পার্থক্য `APP_ENV` + env vars-এ; admin/team-only সুবিধা `internal` role-এ; shipped-but-dark feature `PlatformSetting`-ভিত্তিক feature flag-এ। Code `main`-এ disabled অবস্থায় যেতে পারে, কিন্তু unfinished code `dev`-এ যাবে না।
   - CI (`.github/workflows/ci.yml`): প্রতিটি PR-তে `vitest`, `lint`, `tsc` বাধ্যতামূলক।

---

## ৫. 🌐 সাবডোমেইন সিস্টেম ও রাউটিং আর্কিটেকচার (`proxy.ts`)

সমস্ত ডোমেইন, সাবডোমেইন, ক্লিন URL রিডাইরেক্ট ও ইন্টারনাল রিরাইট [proxy.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/proxy.ts) (Next.js Middleware + `clerkMiddleware`)-এর মাধ্যমে নিয়ন্ত্রিত হয় (`NEXT_PUBLIC_APP_DOMAIN ?? 'chatsfly.com'`):

### ৫.১ Intended production domain mapping (বর্তমান deployment pre-launch test)

| ডোমেইন | ভূমিকা | ব্রাউজার URL উদাহরণ | ইন্টারনাল Next.js রুট | বিশেষ আচরণ / রিডাইরেক্ট |
| :--- | :--- | :--- | :--- | :--- |
| **`chatsfly.com`** (`www.chatsfly.com`) | পাবলিক ল্যান্ডিং ও মার্কেটিং সাইট | `/`, `/pricing`, `/tutorial`, `/blog` | `app/(root)/*` | `/dashboard/*` গেলে ➔ `app.chatsfly.com/*`; `/admin/*` গেলে ➔ `cfhq.chatsfly.com/*` |
| **`app.chatsfly.com`** | মার্চেন্ট ড্যাশবোর্ড (**Clean URLs**) | `/overview`, `/inbox`, `/aiagents`, `/orders` | `/dashboard/overview`, `/dashboard/inbox`, ইত্যাদি | রুট `/` গেলে `/overview`-তে রিডাইরেক্ট; কেউ `/dashboard/*` দিলে `/dashboard` কেটে ক্লিন URL-এ রিডাইরেক্ট; মার্কেটিং পেজ দিলে মেইন ডোমেইনে রিডাইরেক্ট |
| **`cfhq.chatsfly.com`** | এডমিন প্যানেল (**Clean URLs & Masked Subdomain**) | `/`, `/contacts`, `/branding`, `/users`, `/blogs` | `/admin`, `/admin/contacts`, `/admin/branding`, `/admin/blog` | রুট `/` সরাসরি `/admin` সার্ভ করে; `/blogs` অ্যালিয়াস `/admin/blog`-এ রিরাইট হয়; `/admin/*` টাইপ করলে ক্লিন URL-এ রিডাইরেক্ট; `/dashboard/*` দিলে `app.chatsfly.com/*`-এ পাঠায় |
| **`admin.chatsfly.com`** | লিগ্যাসি এডমিন সাবডোমেইন | `/admin/...` বা `/...` | — | সিকিউরিটির কারণে ডাইরেক্ট এক্সপোজ না করে `301` পার্মানেন্ট রিডাইরেক্ট করে `cfhq.chatsfly.com/*`-এ পাঠিয়ে দেয় |
| **`dev.chatsfly.com`** | অল-ইন-ওয়ান Dev / Staging | `/`, `/dashboard/overview`, `/admin` | যথারীতি `/`, `/dashboard/*`, `/admin/*` | **`isDevDomain` আইসোলেশন:** কখনোই `app.` বা `cfhq.` প্রোডাকশন সাবডোমেইনে রিডাইরেক্ট হয় না। একটি ডোমেইনেই সব রুট চলে |

### ৫.২ ড্যাশবোর্ড ও এডমিন UI-এর ক্লিন URL অ্যাডাপ্টেশন
ক্লিন URL রিরাইটের সাথে সিঙ্কে থাকার জন্য নিচের কম্পোনেন্টগুলো আপডেট করা হয়েছে:
- **মার্চেন্ট সাইডবার ([components/layout/Sidebar.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/components/layout/Sidebar.tsx)):** `normalizedPathname` ব্যবহার করে `/overview` এবং `/dashboard/overview` উভয় অবস্থাতেই সঠিকভাবে active মেনু হাইলাইট করে।
- **মার্চেন্ট হেডার ([components/layout/dashboardHeader.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/components/layout/dashboardHeader.tsx)):** Clerk `UserButton`-এর ভেতরে **"Client Side"** মেনু অ্যাকশন আছে। ক্লিক করলে এটি বর্তমান হোস্ট থেকে `app.`, `admin.`, বা `cfhq.` প্রিফিক্স বাদ দিয়ে সরাসরি মেইন ডোমেইনে (`https://chatsfly.com/`) নিয়ে যায়।
- **এডমিন সাইডবার ([components/admin/AdminSidebar.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/components/admin/AdminSidebar.tsx)):** `cfhq`-তে থাকলে লিংকগুলো অটো ক্লিন ফরম্যাটে (`/`, `/blog`, `/contacts` ইত্যাদি) রেন্ডার হয় (`dev`-এ `/admin/*` থাকে)। নিচের "Back to merchant dashboard" লিংক `cfhq`-তে থাকলে সরাসরি `https://app.chatsfly.com/overview`-এ নেভিগেট করে।
- **এডমিন হেডার ([components/admin/AdminHeader.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/components/admin/AdminHeader.tsx)):** লোগোর লিংক `cfhq`-তে `/` এবং `dev`-এ `/admin`-এ পয়েন্ট করে। Clerk `UserButton` মেনুতে **"Client Side"** বাটন যুক্ত আছে, যা `https://chatsfly.com/`-এ ব্যাক করে।

---

## ৬. 🔐 Authentication, Admin RBAC & ডায়নামিক ব্র্যান্ডিং

### ৬.১ Admin Role ও নিরাপত্তা ব্যবস্থা
এডমিন প্যানেল (`cfhq.chatsfly.com` এবং `/admin/*`) দুই স্তরে সুরক্ষিত:
1. **Middleware স্তরে ([proxy.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/proxy.ts) + [lib/core/admin-rbac.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/lib/core/admin-rbac.ts)):**
   - `cfhq` সাবডোমেইনের (`/sign-in`, `/sign-up`, `/api/*`, assets বাদে) সব রুটে `await auth.protect()` বাধ্যতামূলক।
   - Clerk `sessionClaims.publicMetadata.role` (অথবা `metadata.role`) চেক করা হয় (`admin` বা `super_admin` না হলে মার্চেন্ট ড্যাশবোর্ডে `?error=admin_unauthorized` দিয়ে রিডাইরেক্ট)।
2. **Server-Side স্তরে ([lib/core/admin-auth.ts](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/lib/core/admin-auth.ts) & [app/(admin)/admin/layout.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/app/%28admin%29/admin/layout.tsx)):**
   - `requireAdmin()` (পেজগুলোর জন্য) এবং `requireAdminApi()` (API-এর জন্য) প্রথমে Clerk `publicMetadata.role` এবং এরপর Prisma `User.role` যাচাই করে।
   - **সাজেশন/পরবর্তী লেয়ার:** ভবিষ্যতে অতিরিক্ত প্রোডাকশন সিকিউরিটির জন্য `cfhq.chatsfly.com`-এর সামনে **Cloudflare Zero Trust Access** (ইমেইল OTP / Allowlist) বসানোর পরিকল্পনা রয়েছে।

### ৬.২ ডায়নামিক ব্র্যান্ডিং ও ফ্যাভিকন ([app/(admin)/admin/branding/page.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/app/%28admin%29/admin/branding/page.tsx))
- এডমিন ব্র্যান্ডিং পেজ থেকে রিয়েল-টাইমে সাইটের **Header Logo**, **Footer Logo**, কালার প্যালেট এবং **Favicon** পরিবর্তন, প্রিভিউ এবং রিসেট করা যায়।
- ডিফল্ট ফ্যাভিকন [public/favicon.ico](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/public/favicon.ico)-তে রয়েছে। কাস্টম ফ্যাভিকন আপলোড করলে [app/layout.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/app/layout.tsx) SSR-এ `<link rel="icon" href={faviconHref} />` রেন্ডার করে এবং [components/branding-provider.tsx](file:///c:/Users/Night%20Fury/Programming/Projects/DriplareAI/components/branding-provider.tsx) ক্লায়েন্ট সাইডে সাথে সাথে DOM আপডেট করে।

---

## ৭. 📁 বর্তমান ফোল্ডার ও রাউট স্ট্রাকচার

```text
app/
├── layout.tsx                        # Root layout (Theme, I18n, Region, Clerk, Branding SSR + Dynamic Favicon)
├── globals.css                       # Tailwind v4 theme CSS variables (হালকা ও ডার্ক মোড)
├── (root)/                           # পাবলিক মার্কেটিং পেজ (pricing, tutorial, blog)
├── (auth)/                           # Clerk Auth (sign-in, sign-up)
├── (dashboard)/
│   ├── layout.tsx                    # DashboardLayout (DashboardHeader, Sidebar, BotTabStrip, LiveWidget, Feedback)
│   └── dashboard/                    # মার্চেন্ট প্যানেল (app.chatsfly.com-এ "/dashboard" ছাড়া ক্লিন URL হিসেবে চলে)
│       ├── overview/                 # ড্যাশবোর্ড ওভারভিউ ও স্ট্যাটস
│       ├── inbox/                    # লাইভ Omnichannel Inbox (AI + Human takeover)
│       ├── aiagents/                 # AI Agents তৈরি, এডিট, চ্যাট টেস্ট, সোর্স, ইন্টিগ্রেশন, অ্যানালিটিক্স
│       ├── knowledge-base/           # কমন নলেজ বেস ম্যানেজমেন্ট
│       ├── platforms/                # Facebook, WhatsApp, Instagram, Web Widget কানেকশন
│       ├── automations/              # রুলস ও ব্রডকাস্ট অটোমেশন
│       ├── contacts/, leads/, deals/, tasks/, records/  # CRM এবং ডাইনামিক বিজনেস ডেটা
│       ├── products/, orders/, couriers/, discounts/    # E-Commerce & Fulfillment
│       ├── usage/, payment/, settings/, setup/          # Wallet usage/top-up, legacy billing cleanup, settings ও onboarding
├── (admin)/
│   └── admin/                        # এডমিন প্যানেল (cfhq.chatsfly.com-এ "/admin" ছাড়া ক্লিন URL হিসেবে চলে)
│       ├── page.tsx                  # Admin Dashboard Overview
│       ├── blog/, contacts/, feedback/                 # কন্টেন্ট ও সাপোর্ট ম্যানেজমেন্ট
│       ├── workspaces/, users/, bots/                  # প্ল্যাটফর্ম গভর্ন্যান্স
│       ├── ai-settings/, pricing/, observability/, system/ # AI রেট, প্রাইসিং, লগ ও হেলথ
│       ├── platforms/, branding/, billing/             # ইন্টিগ্রেশন কনফিগ, ডায়নামিক ব্র্যান্ডিং ও বিলিং
├── widget/ & p/                      # পাবলিক ওয়েবসাইট চ্যাট উইজেট ও পাবলিক পেজ
└── api/                              # Next.js API routes (webhooks, internal, cron, admin, merchant, widget)

prisma/schema/                        # Multi-file Prisma 7.8.0 schema (9 PostgreSQL schemas)
├── base.prisma, auth.prisma, merchant.prisma, automation.prisma
└── billing.prisma, admin.prisma, crm.prisma, workspaceAi.prisma

public/locales/{en,bn}/               # ২৯টি আলাদা namespace JSON ফাইল (react-i18next)
```
