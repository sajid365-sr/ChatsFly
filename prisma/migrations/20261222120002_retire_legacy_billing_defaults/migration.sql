ALTER TABLE "app_auth"."User"
  ALTER COLUMN "plan" SET DEFAULT 'payg',
  ALTER COLUMN "creditsBalance" SET DEFAULT 0,
  ALTER COLUMN "includedCredits" SET DEFAULT 0;
