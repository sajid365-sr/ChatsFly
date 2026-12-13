# Feature থেকে Release: ChatsFly Workflow

এই গাইডে নতুন feature local development থেকে staging এবং release candidate পর্যন্ত নেওয়ার ধাপ দেওয়া হলো।

> **বর্তমান deployment অবস্থা:** Coolify-তে `ChatsFly (Live)` ও `ChatsFly (Dev)`—দুটিই pre-launch test deployment। `Live` নামটি production চালু আছে বোঝায় না। তবে একই VPS-এ দুটো app, database, n8n ও Coolify চলায় build-গুলো একই RAM/CPU ভাগ করে।

## ১. VS Code-এ project root ও terminal

1. VS Code-এ ChatsFly repository folder খুলুন।
2. **Terminal → New Terminal** নির্বাচন করুন। সাধারণত PowerShell খুলবে।
3. নিশ্চিত করুন terminal project root-এ আছে:

   ```powershell
   Get-Location
   git status --short
   ```

   `Get-Location`-এ repository root দেখাতে হবে। প্রয়োজন হলে:

   ```powershell
   Set-Location "C:\Users\Night Fury\Programming\Projects\DriplareAI"
   ```

`git status --short`-এ আগের কোনো uncommitted change থাকলে branch বদলানোর আগে সেগুলো বুঝে নিন; নিজের পরিবর্তন stash বা discard করবেন না।

## ২. `dev` থেকে feature branch তৈরি

PowerShell terminal-এ:

```powershell
git fetch origin
git switch dev
git pull --ff-only origin dev
git switch -c feature/agent-import
```

`feature/agent-import` শুধু উদাহরণ—আপনার feature অনুযায়ী branch name দিন। একই নামে branch আগে থাকলে অন্য নাম বেছে নিন। Feature সরাসরি `dev` বা `main` branch-এ তৈরি করবেন না।

## ৩. Local checks চালানো

কোড পরিবর্তনের পরে terminal-এ, project root থেকে:

```powershell
npx vitest run
npm run lint
npx tsc --noEmit
npm run build
```

- `npm ci` শুধু নতুন machine/setup-এ, অথবা `package.json`/`package-lock.json` বদলালে চালান।
- Prisma schema বদলালে:

  ```powershell
  npx prisma validate --schema=prisma/schema
  ```

- `npm run build` চালানোর আগে চলমান `npm run dev` server বন্ধ করুন। দুটো একই `.next` directory ব্যবহার করে।
- Build-এ `cpus: 2` ব্যবহার হয়; তাই আগের তুলনায় build ধীর হতে পারে, কিন্তু একই 8 GB VPS-এ একসঙ্গে worker কম চলে।
- `.env` বা secret কখনো Git-এ stage/commit করবেন না। `git status --short` দেখে তারপর শুধু প্রয়োজনীয় file stage করুন।

## ৪. Commit ও branch GitHub-এ push

যে file-গুলো feature-এ বদলেছে সেগুলো নির্দিষ্ট করে stage করুন:

```powershell
git status --short
git add -- .\app\dashboard\example.ts .\lib\example.ts
git commit -m "feat: describe the feature"
git push -u origin feature/agent-import
```

উপরের file path ও branch name উদাহরণ; নিজের আসল পরিবর্তিত file ও branch name ব্যবহার করুন। সাধারণত feature-এর জন্য `git add .` এড়িয়ে চলুন—এতে ভুল করে secret বা unrelated file stage হতে পারে। চাইলে VS Code **Source Control** panel-এ শুধু প্রয়োজনীয় file-এর পাশে `+` চাপেও stage করতে পারেন।

## ৫. GitHub website-এ PR ও CI check

1. GitHub repository খুলে **Pull requests → New pull request** চাপুন।
2. **base** হিসেবে `dev`, **compare** হিসেবে আপনার `feature/<short-name>` নির্বাচন করুন।
3. Diff review করুন; description-এ কী বদলেছে এবং কোন local checks চালিয়েছেন লিখুন।
4. **Create pull request** চাপুন।
5. PR-এর **Checks** tab বা Conversation page-এর checks অংশে `quality` check দেখুন।

### Green, pending ও failed status

- **সবুজ check / “All checks have passed”**: CI checks pass করেছে।
- **হলুদ pending/running**: শেষ হওয়া পর্যন্ত অপেক্ষা করুন।
- **লাল X / “Some checks were not successful”**: CI fail করেছে; শুধু workflow “completed” দেখালেই pass বোঝায় না।

Fail হলে:

1. PR-এর failed check-এর পাশে **Details** চাপুন।
2. GitHub Actions run-এ `quality` job খুলুন।
3. যে step লাল হয়েছে—যেমন **Unit & integration tests**, **ESLint** বা **TypeScript**—সেটি expand করে error-এর আশেপাশের log পড়ুন।
4. কোডে fix করে একই feature branch-এ নতুন commit push করুন। নতুন CI run নিজে থেকে শুরু হবে।

Code বদলানোর পরে পুরোনো run-এর **Re-run jobs** চাপার বদলে নতুন commit push করুন। GitHub merge button check fail হলেও কখনো কখনো চালু থাকতে পারে; সব required check green না হওয়া পর্যন্ত merge করবেন না।

## ৬. PR merge → Dev Coolify deployment

CI green এবং code review শেষ হলে feature PR-টি `dev`-এ merge করুন। GitHub Actions CI কেবল tests/lint/typecheck চালায়—এটি Coolify deployment নয়।

`dev` branch update হলে Coolify-তে:

1. **ChatsFly (Dev) → Deployments** খুলুন।
2. নতুন deployment-এর build log দেখুন; status সফল না হওয়া পর্যন্ত অপেক্ষা করুন।
3. Dev domain-এ test করুন—login, feature, API, database, integration ও n8n workflow প্রযোজ্য হলে যাচাই করুন।
4. Test data ও `ChatsFly_dev` database ব্যবহার করুন; live credentials/customer data দিয়ে পরীক্ষা করবেন না।

**একই 8 GB VPS-এর জন্য:** একবারে একটি Coolify app deploy করুন। Dev ও `Live` resource-এর source branch settings যাচাই করুন—দুটো একই branch-এ থাকলে একই push-এ একসঙ্গে build হতে পারে। VPS memory/CPU বাড়তে থাকলে দ্বিতীয় deployment শুরু করবেন না।

## ৭. Release candidate → `main`

Dev testing সফল হলে GitHub website-এ `dev` → `main` PR খুলুন। Checks আবার pass করান, diff review করুন, তারপর merge করুন। `main` update হলে `ChatsFly (Live)` resource build করতে পারে; বর্তমানে সেটিও pre-launch test deployment, তবে এর domain-এ নতুন code যাবে।

Deploy শেষে:

- Coolify deployment log ও app response যাচাই করুন।
- Hostinger RAM/CPU এবং `docker stats --no-stream` দেখুন।
- Error হলে আগের সফল deployment/image-এ rollback করুন; আন্দাজে container restart বা Docker prune করবেন না।
- Schema change থাকলে Dev migration ও test সম্পন্ন করে, release-এর আগে database backup এবং migration/rollback plan নিশ্চিত করুন।

## CI-র বর্তমান lint অবস্থা

২০২৬-১২-১৩ তারিখের repository-wide `npm run lint` report-এ **172টি file-এ 238 errors ও 150 warnings** ছিল। প্রধান rule-গুলো:

| Rule | সংখ্যা | কী বোঝায় |
|---|---:|---|
| `@typescript-eslint/no-explicit-any` | 149 errors | `any`-এর বদলে নির্দিষ্ট type/`unknown` দরকার |
| `react-hooks/set-state-in-effect` | 57 errors | Effect-এর মধ্যে synchronous state update; অনেক ক্ষেত্রে state flow refactor দরকার |
| `@typescript-eslint/no-require-imports` | 25 errors | `require()`-এর বদলে উপযুক্ত ES import দরকার |
| অন্যান্য React Hooks rules | 7 errors | purity, refs, static component ও memoization সংক্রান্ত নিয়ম |
| `@typescript-eslint/no-unused-vars` | 114 warnings | unused import/variable |
| `@next/next/no-img-element` | 30 warnings | কিছু জায়গায় Next `<Image />` বিবেচনা করা দরকার |
| `react-hooks/exhaustive-deps` ও unused-disable warning | 6 warnings | dependency list বা আর প্রয়োজন নেই এমন ESLint disable directive |

এগুলো **ESLint-এর source-code finding**, `ci.yml`-এর bug বা VPS build error নয়; এগুলো fix করা যায়। `any` ও Hooks finding-গুলো স্বয়ংক্রিয়ভাবে suppress না করে type/state flow ঠিক করতে হবে। বর্তমানে Vitest ও TypeScript pass করলেও full ESLint fail করলে GitHub-এর `quality` job লাল থাকবে; workflow step ক্রমানুসারে চলায় ESLint fail হলে GitHub-এ পরের TypeScript step skip হতে পারে। Lint cleanup আলাদা feature branch/PR-এ ভাগ করে করা ভালো—workflow থেকে lint step সরিয়ে বা rule disable করে সবুজ দেখাবেন না।
