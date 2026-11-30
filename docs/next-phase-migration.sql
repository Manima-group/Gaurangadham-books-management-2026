-- Next phase migration (additive only). Run once on production Neon (SQL Editor, database gaurangadham).
BEGIN;

CREATE TABLE "central_request" (
	"id" serial PRIMARY KEY NOT NULL,
	"dham_id" integer NOT NULL,
	"requested_by" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"note" text,
	"decline_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"closed_at" timestamp
);
CREATE TABLE "central_request_line" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"book_id" integer NOT NULL,
	"qty_requested" integer NOT NULL
);
CREATE TABLE "central_shipment" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer,
	"dham_id" integer NOT NULL,
	"sent_by" text NOT NULL,
	"client_key" text,
	"status" text DEFAULT 'on_the_way' NOT NULL,
	"note" text,
	"sent_at" timestamp DEFAULT now() NOT NULL,
	"received_by" text,
	"received_at" timestamp,
	"receive_note" text
);
CREATE TABLE "central_shipment_line" (
	"id" serial PRIMARY KEY NOT NULL,
	"shipment_id" integer NOT NULL,
	"book_id" integer NOT NULL,
	"qty_sent" integer NOT NULL,
	"qty_received" integer DEFAULT 0 NOT NULL,
	"qty_short" integer DEFAULT 0 NOT NULL,
	"qty_damaged" integer DEFAULT 0 NOT NULL
);
CREATE TABLE "daily_report_revision" (
	"id" serial PRIMARY KEY NOT NULL,
	"report_id" integer NOT NULL,
	"revision" integer NOT NULL,
	"edited_by" text NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE "dham_sankalp" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"dham_id" integer NOT NULL,
	"big_target" integer NOT NULL,
	"small_target" integer NOT NULL,
	"set_by" text NOT NULL,
	"set_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE "dham_sankalp_audit" (
	"id" serial PRIMARY KEY NOT NULL,
	"sankalp_id" integer NOT NULL,
	"actor_id" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb NOT NULL,
	"reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "daily_report" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;
ALTER TABLE "dham" ADD COLUMN "sevak_checks_sales" boolean DEFAULT false NOT NULL;
ALTER TABLE "dham" ADD COLUMN "transfers_need_approval" boolean DEFAULT false NOT NULL;
ALTER TABLE "dham_transfer" ADD COLUMN "mode" text DEFAULT 'standard' NOT NULL;
ALTER TABLE "dham_transfer" ADD COLUMN "client_key" text;
ALTER TABLE "user" ADD COLUMN "is_central_store_sevak" boolean DEFAULT false NOT NULL;
CREATE UNIQUE INDEX "cs_client_key_uq" ON "central_shipment" USING btree ("sent_by","client_key");
CREATE INDEX "cs_dham_idx" ON "central_shipment" USING btree ("dham_id","status");
CREATE INDEX "drr_report_idx" ON "daily_report_revision" USING btree ("report_id");
CREATE UNIQUE INDEX "sankalp_campaign_dham_uq" ON "dham_sankalp" USING btree ("campaign_id","dham_id");
CREATE UNIQUE INDEX "dt_client_key_uq" ON "dham_transfer" USING btree ("requested_by","client_key");

COMMIT;
