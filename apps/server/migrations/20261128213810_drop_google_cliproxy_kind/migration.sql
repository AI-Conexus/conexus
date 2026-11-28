-- contract: Google's login through CLIProxyAPI is removed (founder, 2026-11-29); its accounts, sign-ins and company switches go first, so the stricter checks hold.
DELETE FROM "builder"."model_account_sign_in" WHERE "kind" = 'google_cliproxy';--> statement-breakpoint
DELETE FROM "builder"."model_account" WHERE "kind" = 'google_cliproxy';--> statement-breakpoint
DELETE FROM "builder"."company_account_kind" WHERE "kind" = 'google_cliproxy';--> statement-breakpoint
ALTER TABLE "builder"."company_account_kind" DROP CONSTRAINT "company_account_kind_kind", ADD CONSTRAINT "company_account_kind_kind" CHECK ("kind" IN ('claude_subscription', 'openai_codex'));--> statement-breakpoint
ALTER TABLE "builder"."model_account" DROP CONSTRAINT "model_account_kind", ADD CONSTRAINT "model_account_kind" CHECK ("kind" IN ('api_key', 'claude_subscription', 'openai_codex'));--> statement-breakpoint
ALTER TABLE "builder"."model_account_sign_in" DROP CONSTRAINT "model_account_sign_in_kind", ADD CONSTRAINT "model_account_sign_in_kind" CHECK ("kind" IN ('claude_subscription', 'openai_codex'));