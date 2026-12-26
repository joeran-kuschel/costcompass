CREATE TABLE "recurring_cost_amounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"recurring_cost_id" integer NOT NULL,
	"valid_from" date NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	CONSTRAINT "recurring_cost_amounts_recurring_cost_id_valid_from_unique" UNIQUE("recurring_cost_id","valid_from")
);
--> statement-breakpoint
ALTER TABLE "recurring_costs" ADD COLUMN "end_month" date;--> statement-breakpoint
ALTER TABLE "recurring_cost_amounts" ADD CONSTRAINT "recurring_cost_amounts_recurring_cost_id_recurring_costs_id_fk" FOREIGN KEY ("recurring_cost_id") REFERENCES "public"."recurring_costs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Existing costs start in January of the earliest purchase year, or of the current year without purchases.
INSERT INTO "recurring_cost_amounts" ("recurring_cost_id", "valid_from", "amount")
SELECT "id", make_date(COALESCE((SELECT EXTRACT(YEAR FROM MIN("date"))::int FROM "purchases"), EXTRACT(YEAR FROM CURRENT_DATE)::int), 1, 1), "amount"
FROM "recurring_costs";--> statement-breakpoint
ALTER TABLE "recurring_costs" DROP COLUMN "amount";