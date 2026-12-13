# ChatsFly — নতুন সেশনের Context Handoff

**আপডেট:** ২০২৬-১২-১৩
**Repository:** `sajid365-sr/ChatsFly`
**Workspace:** `C:\Users\Night Fury\Programming\Projects\DriplareAI`

এই ফাইলটি নতুন chat/session-এ দিন, যাতে agent বর্তমান branch, অসমাপ্ত কাজ এবং আগের সিদ্ধান্তগুলো বুঝে নিরাপদে চালিয়ে যেতে পারে। Architecture-এর জন্য [project_analysis.md](./project_analysis.md) এবং coding/branching নির্দেশনার জন্য [AGENTS.md](./AGENTS.md) আগে পড়তে হবে।

## Branch merge-এর আগের snapshot

- এই snapshot তৈরির সময় branch ছিল `feature/lint-cleanup`, HEAD `a3c75c7` (`lint: clean up imports and React hook findings`)।
- তখন branch-এ uncommitted Inbox refactor এবং দুইটি Markdown পরিবর্তন ছিল। নতুন session-এ এই snapshot-এর চেয়ে live `git status`-কে অগ্রাধিকার দিন।
- আগের PR #48 user নিজে merge করেছিলেন; lint/handoff পরিবর্তনগুলো সেই PR-এর অংশ ছিল না।

### অসমাপ্ত Inbox lint/type refactor

বর্তমান dirty files:

- `app/(dashboard)/dashboard/inbox/_components/inbox-types.ts` — নতুন shared types; untracked।
- `app/(dashboard)/dashboard/inbox/_components/useInboxState.ts`
- `app/(dashboard)/dashboard/inbox/_components/useInboxActions.ts`
- `app/(dashboard)/dashboard/inbox/_components/useInboxData.ts`
- `app/(dashboard)/dashboard/inbox/_components/useInboxSessionFilters.ts`
- `app/(dashboard)/dashboard/inbox/_components/session-list.tsx`

উদ্দেশ্য: inbox session/message/status-এর `any` সরিয়ে shared typing ব্যবহার করা এবং filter বদলালে selected/active session derived রাখা, যাতে effect-এর ভেতর state sync না লাগে। এই batch **uncommitted**, তাই নতুন কাজ শুরুর আগে diff যাচাই করুন।

সর্বশেষ যাচাই:

- `npx tsc --noEmit` — pass।
- পরিবর্তিত inbox files-এর focused ESLint — error নেই; `session-list.tsx`-এ একটি `<img>` performance warning ছিল।
- `npx vitest run` — **902 pass, 2 fail**। দুই failure-ই `lib/n8n/workflow-drift.test.ts`-এ Facebook ও Instagram-এর `Fetch Integration Secrets: parameters` drift।
- Repository-wide `npm run lint` — **188 errors, 131 warnings**। আনুমানিক বর্তমান প্রধান errors: `no-explicit-any` 134, `react-hooks/set-state-in-effect` 54। Rules disable করা হয়নি।

**পরের কাজ:** Inbox diff ও current UX (session auto-select, filter/search-এ session না পাওয়া, messages stale না দেখানো, delete) review করুন; focused lint/typecheck এবং প্রয়োজনমতো tests আবার চালান। তারপর সিদ্ধান্ত নিন batch local commit করবেন কি না। Repo lint ও n8n drift এখনো পুরোপুরি clean নয়—এগুলোকে pass বলে দেখাবেন না।

## Lint cleanup-এর commit ও অন্য local branch

বর্তমান `feature/lint-cleanup` branch-এর প্রথম batch `a3c75c7` commit-এ আছে। এতে ESM import, কিছু `any`/React Hooks findings, dynamic icon/image handling ও task overdue calculation সংশোধন হয়েছে। এতে lint report আগের **238 errors/150 warnings** থেকে **198/133**-এ নেমেছিল; Inbox partial batch-এর পর সর্বশেষ ফল **188/131**। কোনো branch push হয়নি।

আরেকটি local branch আছে: **`feature/low-memory-vps-build`**। এতে:

- `f4ea00e` — Next build worker `2`-এ সীমিত করা, Docker/CI-তে redundant Prisma generation সরানো এবং WhatsApp n8n secret endpoint alignment।
- `41a8a4b` — `RELEASE_WORKFLOW_BN.md` নামে বাংলায় feature-to-release workflow guide।

এই branch-ও push/merge হয়নি। Guide-টি **বর্তমান `feature/lint-cleanup` worktree-তে নেই**; দেখতে হলে branch বদলানোর আগে dirty Inbox কাজ commit/stash করতে হবে, অথবা `git show feature/low-memory-vps-build:RELEASE_WORKFLOW_BN.md` দিয়ে পড়তে হবে। Low-memory change-এর আগের validation-এ build (2 workers), TypeScript এবং Vitest 904/904 pass ছিল; Docker CLI local-এ না থাকায় container image build যাচাই করা যায়নি।

## Deployment / VPS / CI — গুরুত্বপূর্ণ সত্য

- Hostinger VPS প্রায় **8 GB RAM**; একই VPS-এ Coolify, দুই ChatsFly app, PostgreSQL/PGVector, Redis এবং n8n চলে।
- `ChatsFly (Live)` নামটি শুধু Coolify resource label। ব্যবহারকারীর স্পষ্টীকরণ অনুযায়ী **Live ও Dev—দুটিই pre-launch testing**, public production/customer service নয়।
- `main` branch production release-এর intended branch; বর্তমানে main-connected deployment-ও পরীক্ষা/সেটআপের জন্য।
- আগের Hostinger graph ও kernel log-এ build/deployment সময়ে CPU/RAM saturation এবং OOM দেখা গিয়েছিল; `n8n` ও `next-server` process kill হয়েছিল। Disk তখন পূর্ণ ছিল না। Resource বাঁচাতে দুই Coolify app একসঙ্গে deploy করবেন না।
- Coolify/site outage পরে সেরে উঠেছিল। Docker ও core containers running/healthy ছিল—কিন্তু নির্দিষ্ট failed Coolify deployment-এর শেষ failure line/step সবসময় জানা যায়নি। Deployment failure এবং GitHub CI failure আলাদা ঘটনা।
- `project_analysis.md`-এ আগে ভুল করে Live-কে production বলা ছিল। বর্তমান working branch-এ সেটি pre-launch status অনুযায়ী সংশোধন করা হয়েছে; update এখনো uncommitted।
- Low-memory worker/Docker/CI changes আলাদা local branch-এ আছে; বর্তমান `feature/lint-cleanup` বা `dev`-এ সেগুলো আছে ধরে নেবেন না।

### PR #48 ও n8n CI failure

- PR `#48` (`dev` → `main`) failing checks থাকা সত্ত্বেও merge হয়েছিল; merge commit `aec776bc9266e5cc98bb0561c8e60d2e0b852dc6`।
- CI run `49014443081`-এ install/Prisma generation সফল, কিন্তু Vitest-এ 902 pass ও 2 fail; তাই ESLint/TypeScript step skip হয়েছিল।
- দুই failure: Facebook ও Instagram workflow export-এর `Fetch Integration Secrets` node parameters canonical `lib/n8n/shared-nodes.json`-এর সঙ্গে drift।
- Main push run `49014459485` ও Dev push run `49014386655`-এর failure logs আগের agent-এর কাছে এখনো পর্যালোচনা বাকি ছিল।
- **`npm run n8n:sync` অন্ধভাবে চালাবেন না।** আগে canonical shared node ও exported workflows-এর exact parameter difference তুলনা করুন; user workflow, credentials বা pin data overwrite করবেন না।
- Coolify-তে Dev deployment `6b18710`-এ failed দেখানো হয়েছিল (সময় প্রায় 1h12m37s, header-এ “Running (no healthcheck)”)। “No healthcheck” মানে health check configure করা নেই—এটি successful deployment-এর প্রমাণ নয়।

## এই conversation-এ হওয়া কাজের সারাংশ

1. **Instagram integration diagnostics:** account connect-এ Graph/linked Page থেকে পাওয়া Instagram account ID database config-এ কীভাবে যায় এবং webhook event/n8n normalization-এ কোন ID আসে তা অনুসন্ধান করা হয়েছে। User-এর `trendirect.shop`-এ saved ID ও n8n payload ID mismatch ছিল; পুরোনো Meta webhook subscription/account configuration সম্ভাব্য কারণ হিসেবে বিবেচিত হয়েছিল।
2. **Platform connection UI:** সাধারণ merchant-এর জন্য technical webhook/echo/test controls সরল করা, অপ্রয়োজনীয় “Choose an AI Agent” বাদ, Reconnect ও token expiry/status দেখানোর দিকনির্দেশ/কাজ করা হয়েছে। নতুন account connect/reconnect flow-এ provider webhook subscriptions কীভাবে ensure হচ্ছে—পরবর্তী session-এ actual current code ও Meta behavior মিলিয়ে verify করুন।
3. **Coolify outage/build:** user-provided evidence-এ VPS RAM/CPU spike ও OOM-এর সঙ্গে `n8n`/Next process kills দেখা যায়; disk exhaustion প্রধান কারণ ছিল না। Sequential deployments ও lower build concurrency দরকার।
4. **CI explanation:** `.github/workflows/ci.yml` PR/push checks চালায়, deployment নয়। GitHub PR page-এর **Checks → quality job → failed step → logs**-এ failure দেখতে হবে। সব required checks green না হওয়া পর্যন্ত merge করা উচিত নয়।
5. **Lint cleanup:** আলাদা branch-এ শুরু; lint rules সরানো/disable না করে ছোট batch-এ debt কমানো হচ্ছে।

## নতুন session-এ নিরাপদে শুরু

প্রথমে VS Code terminal-এ repository root থেকে চালান:

```powershell
git status --short
git branch --show-current
git --no-pager log --oneline --decorate -8
```

তারপর:

1. এই ফাইল, `project_analysis.md`, `AGENTS.md`, এবং বর্তমান Inbox diff পড়ুন।
2. Dirty Inbox কাজ হারাবেন না; `git switch`, `git reset`, broad `git clean` বা push করবেন না।
3. User-কে বাংলায় জানান current lint/test blockers এবং আগে Inbox batch finish করবেন কি না।
4. PR-ready করার আগে n8n drift tests ঠিক করুন, তারপর project policy অনুযায়ী `npx vitest run`, `npm run lint`, `npx tsc --noEmit` চালান। Dev server smoke-check দরকার হলে build/dev একসঙ্গে চালাবেন না।
5. Remote push কেবল user স্পষ্ট অনুমতি দিলে।

**কোনো credential, API token বা customer secret এই handoff-এ অন্তর্ভুক্ত করা হয়নি।**
