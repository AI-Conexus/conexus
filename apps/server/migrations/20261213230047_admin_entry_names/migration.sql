ALTER TABLE "audit"."admin_entry" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "audit"."admin_entry" ADD COLUMN "subject_name" text;--> statement-breakpoint
UPDATE "audit"."admin_entry" AS entry
SET "actor_name" = (
  SELECT CASE WHEN entry.actor_kind = 'OPERATOR' THEN 'Conexus' ELSE actor.name END
  FROM "auth"."user" AS actor WHERE actor.id = entry.actor_id
), "subject_name" = (
  SELECT subject.name FROM "auth"."user" AS subject WHERE subject.id = entry.subject_person_id
);--> statement-breakpoint
ALTER TABLE "audit"."admin_entry" ALTER COLUMN "actor_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "audit"."admin_entry" ADD CONSTRAINT "admin_entry_subject_name" CHECK (("subject_name" is null) = ("subject_person_id" is null));