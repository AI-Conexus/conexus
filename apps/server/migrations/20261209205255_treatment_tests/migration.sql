-- contract: two columns are added, the version one with a default and the model run one null, and two CHECKs that every row and insert the previous image makes passes (an empty list, no tests), so that image reads and writes as before (data D6).
ALTER TABLE "treatment"."model_run" ADD COLUMN "tests" jsonb;--> statement-breakpoint
ALTER TABLE "treatment"."version" ADD COLUMN "tests" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "treatment"."model_run" ADD CONSTRAINT "treatment_model_run_tests" CHECK ("tests" IS NULL OR ("status" IN ('BUILT', 'HELD') AND jsonb_typeof("tests") = 'array'));--> statement-breakpoint
ALTER TABLE "treatment"."version" ADD CONSTRAINT "treatment_version_tests" CHECK (jsonb_typeof("tests") = 'array');