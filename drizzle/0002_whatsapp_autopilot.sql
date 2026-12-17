CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"member_id" uuid,
	"kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"to_name" text NOT NULL,
	"to_phone" text NOT NULL,
	"body" text NOT NULL,
	"params" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"channel" text DEFAULT 'manual' NOT NULL,
	"provider_id" text,
	"error" text,
	"for_day" date NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "auto_reminders" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "expiry_notice" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "daily_report" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "report_phone" text;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "expired_template" text DEFAULT 'Hi {name}, your {plan} membership at {gym} ended on {date}. We miss you! Renew today and get back on track.' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "messages_org_key" ON "messages" USING btree ("org_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "messages_org_status" ON "messages" USING btree ("org_id","status","for_day");--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
