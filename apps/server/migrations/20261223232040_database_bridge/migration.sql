CREATE TABLE "connectors"."database_reach" (
	"connection_id" uuid PRIMARY KEY,
	"company_id" text NOT NULL,
	"kind" text NOT NULL,
	"hostname" text,
	"tunnel_id" text,
	"dns_record_id" text,
	"access_app_id" text,
	"access_policy_id" text,
	"service_token_id" text,
	CONSTRAINT "database_reach_kind" CHECK (("kind" = 'DIRECT' AND num_nonnulls("hostname", "tunnel_id", "dns_record_id", "access_app_id", "access_policy_id", "service_token_id") = 0)
        OR ("kind" = 'CLOUDFLARE' AND num_nonnulls("hostname", "tunnel_id", "dns_record_id", "access_app_id", "access_policy_id", "service_token_id") = 6))
);
--> statement-breakpoint
ALTER TABLE "connectors"."database_reach" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "connectors"."discovered_table" (
	"connection_id" uuid,
	"company_id" text NOT NULL,
	"source" text,
	"label" text NOT NULL,
	"copyable" boolean NOT NULL,
	"key" text[] NOT NULL,
	CONSTRAINT "discovered_table_pkey" PRIMARY KEY("connection_id","source")
);
--> statement-breakpoint
ALTER TABLE "connectors"."discovered_table" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD COLUMN "discovery" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "connectors"."database_reach" ADD CONSTRAINT "database_reach_connection_fkey" FOREIGN KEY ("company_id","connection_id") REFERENCES "connectors"."connection"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "connectors"."discovered_table" ADD CONSTRAINT "discovered_table_connection_fkey" FOREIGN KEY ("company_id","connection_id") REFERENCES "connectors"."connection"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "company_all" ON "connectors"."database_reach" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "operator_all" ON "connectors"."database_reach" AS PERMISSIVE FOR ALL TO "hub_operator" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "company_all" ON "connectors"."discovered_table" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));