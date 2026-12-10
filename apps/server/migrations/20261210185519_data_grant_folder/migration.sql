-- contract: a nullable column with no default, and the unique key and the two CHECKs dropped and re-added with the FOLDER kind, so every row and insert the previous image makes still passes (data D6).
ALTER TABLE "access"."data_grant" ADD COLUMN "folder" text;--> statement-breakpoint
ALTER TABLE "access"."data_grant" DROP CONSTRAINT "data_grant_one_key";--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_one_key" UNIQUE NULLS NOT DISTINCT("company_id","to_kind","person_id","team_id","on_kind","connection_id","operation_id","layer","folder","lake_table_id","treatment_model_id");--> statement-breakpoint
ALTER TABLE "access"."data_grant" DROP CONSTRAINT "data_grant_on_kind", ADD CONSTRAINT "data_grant_on_kind" CHECK ("on_kind" in ('CONNECTION', 'TOOL', 'LAYER', 'FOLDER', 'LAKE_TABLE', 'TREATMENT_MODEL'));--> statement-breakpoint
ALTER TABLE "access"."data_grant" DROP CONSTRAINT "data_grant_on", ADD CONSTRAINT "data_grant_on" CHECK (("connection_id" is not null) = ("on_kind" in ('CONNECTION', 'TOOL'))
        and ("operation_id" is not null) = ("on_kind" = 'TOOL')
        and ("level" is not null) = ("on_kind" = 'CONNECTION')
        and ("layer" is not null) = ("on_kind" in ('LAYER', 'FOLDER', 'LAKE_TABLE'))
        and ("folder" is not null) = ("on_kind" = 'FOLDER')
        and ("lake_table_id" is not null) = ("on_kind" = 'LAKE_TABLE')
        and ("treatment_model_id" is not null) = ("on_kind" = 'TREATMENT_MODEL')
        and ("on_kind" <> 'LAKE_TABLE' or "layer" in ('bronze', 'silver')));