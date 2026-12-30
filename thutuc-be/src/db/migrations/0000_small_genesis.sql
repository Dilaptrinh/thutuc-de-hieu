CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "public"."admin_action_source" AS ENUM('WEB', 'TELEGRAM', 'SYSTEM');--> statement-breakpoint
CREATE TYPE "public"."admin_action_type" AS ENUM('LOGIN', 'LOGOUT', 'DRAFT_SAVE', 'DRAFT_DISCARD', 'PUBLISH', 'ROLLBACK', 'VISIBILITY', 'SNAPSHOT_ACTION', 'FEEDBACK_REVIEW', 'CATEGORY_SAVE', 'PAGE_SAVE', 'PAGE_DELETE', 'SETTINGS_SAVE', 'USER_SAVE', 'PASSWORD_CHANGE', 'NOTE_ADD', 'JOB_ENQUEUE');--> statement-breakpoint
CREATE TYPE "public"."admin_role" AS ENUM('ADMIN', 'EDITOR');--> statement-breakpoint
CREATE TYPE "public"."check_status" AS ENUM('NO_CHANGE', 'CHANGED', 'FAILED', 'SKIPPED_DUPLICATE');--> statement-breakpoint
CREATE TYPE "public"."check_trigger" AS ENUM('CRON', 'MANUAL', 'IMPORT');--> statement-breakpoint
CREATE TYPE "public"."feedback_status" AS ENUM('NEW', 'REVIEWED');--> statement-breakpoint
CREATE TYPE "public"."feedback_type" AS ENUM('OUTDATED', 'LOCAL_TIP', 'BUG');--> statement-breakpoint
CREATE TYPE "public"."relation_type" AS ENUM('RELATED', 'NEXT_STEP', 'PREREQUISITE', 'ALTERNATIVE');--> statement-breakpoint
CREATE TYPE "public"."snapshot_severity" AS ENUM('MINOR', 'CRITICAL');--> statement-breakpoint
CREATE TYPE "public"."snapshot_status" AS ENUM('PENDING', 'DRAFTING', 'APPROVED', 'IGNORED');--> statement-breakpoint
CREATE TYPE "public"."version_status" AS ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."worker_job_status" AS ENUM('QUEUED', 'RUNNING', 'DONE', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."worker_job_type" AS ENUM('CHECK_PROCEDURE', 'IMPORT_PROCEDURE');--> statement-breakpoint
CREATE TABLE "admin_actions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_admin_id" bigint,
	"source" "admin_action_source" NOT NULL,
	"action" "admin_action_type" NOT NULL,
	"entity_type" text,
	"entity_id" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_sessions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"csrf_token" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text NOT NULL,
	"role" "admin_role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_email_unique" UNIQUE("email"),
	CONSTRAINT "admin_users_email_lowercase" CHECK ("admin_users"."email" = lower("admin_users"."email"))
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"slug" varchar(64) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_pages" (
	"slug" varchar(64) PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body_md" text DEFAULT '' NOT NULL,
	"meta_title" text DEFAULT '' NOT NULL,
	"meta_description" text DEFAULT '' NOT NULL,
	"show_in_footer" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"updated_by_admin_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "procedure_check_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"procedure_code" varchar(32) NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"trigger" "check_trigger" NOT NULL,
	"status" "check_status" NOT NULL,
	"raw_hash" varchar(64),
	"http_status" integer,
	"error_message" text,
	"duration_ms" integer
);
--> statement-breakpoint
CREATE TABLE "procedure_relations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"from_procedure_code" varchar(32) NOT NULL,
	"to_procedure_code" varchar(32) NOT NULL,
	"relation_type" "relation_type" NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "procedure_relations_no_self" CHECK ("procedure_relations"."from_procedure_code" <> "procedure_relations"."to_procedure_code")
);
--> statement-breakpoint
CREATE TABLE "procedure_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"procedure_code" varchar(32) NOT NULL,
	"base_raw_hash" varchar(64) NOT NULL,
	"raw_hash" varchar(64) NOT NULL,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"proposed_tree" jsonb,
	"ai_diff_summary" text DEFAULT '' NOT NULL,
	"severity" "snapshot_severity" DEFAULT 'MINOR' NOT NULL,
	"status" "snapshot_status" DEFAULT 'PENDING' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"prompt_version" text DEFAULT '' NOT NULL,
	"telegram_message_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "procedure_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"procedure_code" varchar(32) NOT NULL,
	"version" integer NOT NULL,
	"status" "version_status" DEFAULT 'DRAFT' NOT NULL,
	"source_snapshot_id" bigint,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"category" varchar(64) NOT NULL,
	"source_url" text DEFAULT '' NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decision_tree" jsonb,
	"legal_basis" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"practical_notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"faqs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"relations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"change_summary" text DEFAULT '' NOT NULL,
	"created_by_admin_id" bigint,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "procedure_versions_non_draft_has_tree" CHECK ("procedure_versions"."status" = 'DRAFT' OR "procedure_versions"."decision_tree" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "procedures" (
	"code" varchar(32) PRIMARY KEY NOT NULL,
	"slug" varchar(255) NOT NULL,
	"category" varchar(64) NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"search_text" text NOT NULL,
	"source_url" text DEFAULT '' NOT NULL,
	"legal_basis" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decision_tree" jsonb,
	"practical_notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"faqs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_raw_hash" varchar(64) DEFAULT '' NOT NULL,
	"is_outdated_warning" boolean DEFAULT false NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"published_version_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"last_verified_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "procedures_slug_unique" UNIQUE("slug"),
	CONSTRAINT "procedures_published_requires_tree_and_version" CHECK ("procedures"."is_published" = false OR ("procedures"."decision_tree" IS NOT NULL AND "procedures"."published_version_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by_admin_id" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_feedbacks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"procedure_code" varchar(32),
	"type" "feedback_type" NOT NULL,
	"province" varchar(64),
	"content" text NOT NULL,
	"status" "feedback_status" DEFAULT 'NEW' NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by_admin_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_feedbacks_content_length" CHECK (char_length("user_feedbacks"."content") BETWEEN 10 AND 2000)
);
--> statement-breakpoint
CREATE TABLE "worker_jobs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"type" "worker_job_type" NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "worker_job_status" DEFAULT 'QUEUED' NOT NULL,
	"result" jsonb,
	"error" text,
	"requested_by_admin_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_actor_admin_id_admin_users_id_fk" FOREIGN KEY ("actor_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_user_id_admin_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_pages" ADD CONSTRAINT "content_pages_updated_by_admin_id_admin_users_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_relations" ADD CONSTRAINT "procedure_relations_from_procedure_code_procedures_code_fk" FOREIGN KEY ("from_procedure_code") REFERENCES "public"."procedures"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_relations" ADD CONSTRAINT "procedure_relations_to_procedure_code_procedures_code_fk" FOREIGN KEY ("to_procedure_code") REFERENCES "public"."procedures"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_snapshots" ADD CONSTRAINT "procedure_snapshots_procedure_code_procedures_code_fk" FOREIGN KEY ("procedure_code") REFERENCES "public"."procedures"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_procedure_code_procedures_code_fk" FOREIGN KEY ("procedure_code") REFERENCES "public"."procedures"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_source_snapshot_id_procedure_snapshots_id_fk" FOREIGN KEY ("source_snapshot_id") REFERENCES "public"."procedure_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_category_categories_slug_fk" FOREIGN KEY ("category") REFERENCES "public"."categories"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_created_by_admin_id_admin_users_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedures" ADD CONSTRAINT "procedures_category_categories_slug_fk" FOREIGN KEY ("category") REFERENCES "public"."categories"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedures" ADD CONSTRAINT "procedures_published_version_id_procedure_versions_id_fk" FOREIGN KEY ("published_version_id") REFERENCES "public"."procedure_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_updated_by_admin_id_admin_users_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_feedbacks" ADD CONSTRAINT "user_feedbacks_procedure_code_procedures_code_fk" FOREIGN KEY ("procedure_code") REFERENCES "public"."procedures"("code") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_feedbacks" ADD CONSTRAINT "user_feedbacks_reviewed_by_admin_id_admin_users_id_fk" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_jobs" ADD CONSTRAINT "worker_jobs_requested_by_admin_id_admin_users_id_fk" FOREIGN KEY ("requested_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_actions_created_idx" ON "admin_actions" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_sessions_user_idx" ON "admin_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "content_pages_published_sort_idx" ON "content_pages" USING btree ("is_published","sort_order");--> statement-breakpoint
CREATE INDEX "procedure_check_logs_code_checked_idx" ON "procedure_check_logs" USING btree ("procedure_code","checked_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "procedure_relations_unique" ON "procedure_relations" USING btree ("from_procedure_code","to_procedure_code","relation_type");--> statement-breakpoint
CREATE UNIQUE INDEX "procedure_snapshots_active_dedupe" ON "procedure_snapshots" USING btree ("procedure_code","raw_hash") WHERE "procedure_snapshots"."status" IN ('PENDING', 'DRAFTING');--> statement-breakpoint
CREATE INDEX "procedure_snapshots_code_created_idx" ON "procedure_snapshots" USING btree ("procedure_code","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "procedure_snapshots_status_idx" ON "procedure_snapshots" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "procedure_versions_code_version_unique" ON "procedure_versions" USING btree ("procedure_code","version");--> statement-breakpoint
CREATE UNIQUE INDEX "procedure_versions_single_draft_unique" ON "procedure_versions" USING btree ("procedure_code") WHERE "procedure_versions"."status" = 'DRAFT';--> statement-breakpoint
CREATE INDEX "procedure_versions_code_status_idx" ON "procedure_versions" USING btree ("procedure_code","status");--> statement-breakpoint
CREATE INDEX "procedure_versions_status_published_idx" ON "procedure_versions" USING btree ("status","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "procedures_search_text_trgm_idx" ON "procedures" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "procedures_published_category_idx" ON "procedures" USING btree ("is_published","category");--> statement-breakpoint
CREATE INDEX "procedures_published_updated_idx" ON "procedures" USING btree ("is_published","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "user_feedbacks_status_created_idx" ON "user_feedbacks" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "worker_jobs_status_created_idx" ON "worker_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "worker_jobs_active_unique" ON "worker_jobs" USING btree ("type",("payload"->>'code')) WHERE "worker_jobs"."status" IN ('QUEUED', 'RUNNING');