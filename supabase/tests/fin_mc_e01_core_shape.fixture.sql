-- Schema-only laboratory snapshot of Core 17.6, 2026-12-14. No operational records.
-- Catalog-derived columns, defaults, constraints and indexes; not pg_dump and not a backup.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA fin_e3_card_private; CREATE SCHEMA finance_agent_private; CREATE SCHEMA fin_settlement_private;
CREATE SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
SET search_path="$user",public,extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('fixture.uid',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('fixture.jwt',true),''),'{}')::jsonb$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT auth.jwt()->>'role'$$;
CREATE TYPE "auth"."aal_level" AS ENUM ('aal1','aal2','aal3');
CREATE TYPE "auth"."oauth_client_type" AS ENUM ('public','confidential');
CREATE TYPE "auth"."oauth_registration_type" AS ENUM ('dynamic','manual');
CREATE TABLE "auth"."identities" (
 "provider_id" text NOT NULL,
 "user_id" uuid NOT NULL,
 "identity_data" jsonb NOT NULL,
 "provider" text NOT NULL,
 "last_sign_in_at" timestamp with time zone,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "email" text GENERATED ALWAYS AS (lower((identity_data ->> 'email'::text))) STORED,
 "id" uuid DEFAULT gen_random_uuid() NOT NULL
);
CREATE TABLE "auth"."oauth_clients" (
 "id" uuid NOT NULL,
 "client_secret_hash" text,
 "registration_type" auth.oauth_registration_type NOT NULL,
 "redirect_uris" text NOT NULL,
 "grant_types" text NOT NULL,
 "client_name" text,
 "client_uri" text,
 "logo_uri" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "deleted_at" timestamp with time zone,
 "client_type" auth.oauth_client_type DEFAULT 'confidential'::auth.oauth_client_type NOT NULL,
 "token_endpoint_auth_method" text NOT NULL
);
CREATE TABLE "auth"."oauth_consents" (
 "id" uuid NOT NULL,
 "user_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "scopes" text NOT NULL,
 "granted_at" timestamp with time zone DEFAULT now() NOT NULL,
 "revoked_at" timestamp with time zone
);
CREATE TABLE "auth"."sessions" (
 "id" uuid NOT NULL,
 "user_id" uuid NOT NULL,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "factor_id" uuid,
 "aal" auth.aal_level,
 "not_after" timestamp with time zone,
 "refreshed_at" timestamp without time zone,
 "user_agent" text,
 "ip" inet,
 "tag" text,
 "oauth_client_id" uuid,
 "refresh_token_hmac_key" text,
 "refresh_token_counter" bigint,
 "scopes" text
);
CREATE TABLE "auth"."users" (
 "instance_id" uuid,
 "id" uuid NOT NULL,
 "aud" character varying(255),
 "role" character varying(255),
 "email" character varying(255),
 "encrypted_password" character varying(255),
 "email_confirmed_at" timestamp with time zone,
 "invited_at" timestamp with time zone,
 "confirmation_token" character varying(255),
 "confirmation_sent_at" timestamp with time zone,
 "recovery_token" character varying(255),
 "recovery_sent_at" timestamp with time zone,
 "email_change_token_new" character varying(255),
 "email_change" character varying(255),
 "email_change_sent_at" timestamp with time zone,
 "last_sign_in_at" timestamp with time zone,
 "raw_app_meta_data" jsonb,
 "raw_user_meta_data" jsonb,
 "is_super_admin" boolean,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "phone" text DEFAULT NULL::character varying,
 "phone_confirmed_at" timestamp with time zone,
 "phone_change" text DEFAULT ''::character varying,
 "phone_change_token" character varying(255) DEFAULT ''::character varying,
 "phone_change_sent_at" timestamp with time zone,
 "confirmed_at" timestamp with time zone GENERATED ALWAYS AS (LEAST(email_confirmed_at, phone_confirmed_at)) STORED,
 "email_change_token_current" character varying(255) DEFAULT ''::character varying,
 "email_change_confirm_status" smallint DEFAULT 0,
 "banned_until" timestamp with time zone,
 "reauthentication_token" character varying(255) DEFAULT ''::character varying,
 "reauthentication_sent_at" timestamp with time zone,
 "is_sso_user" boolean DEFAULT false NOT NULL,
 "deleted_at" timestamp with time zone,
 "is_anonymous" boolean DEFAULT false NOT NULL
);
CREATE TABLE "fin_e3_card_private"."authorization_requests" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "actor_id" uuid NOT NULL,
 "account_id" uuid NOT NULL,
 "session_id" uuid NOT NULL,
 "requested_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "request_expires_at" timestamp with time zone DEFAULT (clock_timestamp() + '24:00:00'::interval) NOT NULL,
 "approved_at" timestamp with time zone,
 "approved_until" timestamp with time zone,
 "decision_ref" text
);
CREATE TABLE "fin_e3_card_private"."authorizations" (
 "actor_id" uuid NOT NULL,
 "account_id" uuid NOT NULL,
 "decision_ref" text NOT NULL,
 "expires_at" timestamp with time zone NOT NULL,
 "enabled" boolean DEFAULT false NOT NULL
);
CREATE TABLE "fin_e3_card_private"."reviewed_residuals" (
 "id" uuid NOT NULL,
 "authorization_request_id" uuid,
 "actor_id" uuid NOT NULL,
 "session_id" uuid,
 "account_id" uuid NOT NULL,
 "file_name" text NOT NULL,
 "file_digest" text NOT NULL,
 "payload" jsonb NOT NULL,
 "ledger_snapshot" jsonb NOT NULL,
 "decision_ref" text NOT NULL,
 "approved_until" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "applied_at" timestamp with time zone,
 "receipt" jsonb,
 "owner_capability_id" uuid
);
CREATE TABLE "fin_settlement_private"."historical_purchase_settlements" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "entry_id" uuid NOT NULL,
 "source_entry_id" uuid,
 "principal" numeric(20,2) NOT NULL,
 "source_paid" numeric(20,2),
 "reason" text NOT NULL,
 "recorded_by" uuid NOT NULL,
 "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
 "reversed_at" timestamp with time zone,
 "reversed_by" uuid,
 "reversal_reason" text
);
CREATE TABLE "fin_settlement_private"."supplier_credits" (
 "source_event_id" uuid NOT NULL,
 "entry_id" uuid NOT NULL,
 "principal" numeric(20,2) NOT NULL,
 "effective_date" date NOT NULL,
 "evidence" text NOT NULL,
 "recorded_by" uuid NOT NULL,
 "recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE "finance_agent_private"."actions" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "actor_id" uuid NOT NULL,
 "action" text NOT NULL,
 "idempotency_key" text,
 "request_hash" text NOT NULL,
 "summary" jsonb NOT NULL,
 "affected_count" integer NOT NULL,
 "receipt" jsonb NOT NULL
);
CREATE TABLE "public"."amendoim_sealed_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "event_key" text NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "movement_type" text NOT NULL,
 "sacks" integer NOT NULL,
 "previous_balance" integer NOT NULL,
 "new_balance" integer NOT NULL,
 "grams_delta" numeric NOT NULL,
 "grams_previous" numeric NOT NULL,
 "grams_new" numeric NOT NULL,
 "reference_type" text NOT NULL,
 "reference_id" uuid NOT NULL,
 "notes" text,
 "created_by" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."app_admin_capabilities" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "auth_user_id" uuid NOT NULL,
 "capability" text NOT NULL,
 "active" boolean DEFAULT true NOT NULL,
 "granted_by_auth_user_id" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "revoked_at" timestamp with time zone
);
CREATE TABLE "public"."app_users" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "role" text,
 "email" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "auth_user_id" uuid,
 "avatar_url" text,
 "access_model" text DEFAULT 'legacy'::text NOT NULL
);
CREATE TABLE "public"."channel_accounts" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "platform_id" uuid NOT NULL,
 "name" text NOT NULL,
 "external_identifier" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."chocolate_sealed_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "event_key" text NOT NULL,
 "variant_id" uuid NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "movement_type" text NOT NULL,
 "sacks" integer NOT NULL,
 "previous_balance" integer NOT NULL,
 "new_balance" integer NOT NULL,
 "reference_type" text NOT NULL,
 "reference_id" uuid,
 "notes" text,
 "created_by" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."commercial_presentations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "product_id" uuid NOT NULL,
 "variant_id" uuid,
 "name" text NOT NULL,
 "commercial_unit_label" text NOT NULL,
 "conversion_factor" numeric NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "composition_mode" text DEFAULT 'single'::text NOT NULL
);
CREATE TABLE "public"."contact_activities" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "contact_id" uuid NOT NULL,
 "activity_type" text DEFAULT 'follow_up'::text NOT NULL,
 "title" text NOT NULL,
 "description" text,
 "due_date" timestamp with time zone,
 "completed_at" timestamp with time zone,
 "is_completed" boolean DEFAULT false NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."contact_history" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "contact_id" uuid NOT NULL,
 "event_type" text DEFAULT 'note'::text NOT NULL,
 "description" text NOT NULL,
 "old_value" text,
 "new_value" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "interaction_date" timestamp with time zone DEFAULT now(),
 "interaction_type" text DEFAULT 'observacao'::text NOT NULL,
 "event_code" text,
 "event_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE "public"."contact_tag_assignments" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "contact_id" uuid NOT NULL,
 "tag_id" uuid NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."contact_tags" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "color" text DEFAULT '#6366f1'::text NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."contacts" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "type" text DEFAULT 'cliente'::text NOT NULL,
 "name" text NOT NULL,
 "company_name" text,
 "document" text,
 "email" text,
 "phone" text,
 "address" text,
 "city" text,
 "state" text,
 "zip_code" text,
 "notes" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "fantasy_name" text,
 "code" text,
 "person_type" text DEFAULT 'fisica'::text,
 "customer_since" date,
 "taxpayer_type" text,
 "state_registration" text,
 "rg" text,
 "issuing_agency" text,
 "neighborhood" text,
 "address_number" text,
 "address_complement" text,
 "billing_zip_code" text,
 "billing_state" text,
 "billing_city" text,
 "billing_neighborhood" text,
 "billing_address" text,
 "billing_number" text,
 "billing_complement" text,
 "contact_info" text,
 "contact_people" jsonb,
 "landline" text,
 "fax" text,
 "mobile" text,
 "mobile_carrier" text,
 "nfe_email" text,
 "website" text,
 "skype" text,
 "next_visit" date,
 "whatsapp" text,
 "avg_load_percentage" numeric,
 "marital_status" text,
 "profession" text,
 "gender" text,
 "birth_date" date,
 "birthplace" text,
 "photo_url" text,
 "father_name" text,
 "father_cpf" text,
 "mother_name" text,
 "mother_cpf" text,
 "contact_type" text,
 "salesperson" text,
 "default_operation_nature" text,
 "credit_limit_type" text DEFAULT 'unlimited'::text,
 "credit_limit_value" numeric,
 "payment_condition" text,
 "category" text,
 "sales_channels" jsonb DEFAULT '[]'::jsonb,
 "funnel_status" text,
 "temperatura_lead" text DEFAULT 'morno'::text,
 "valor_estimado" numeric DEFAULT 0,
 "ultimo_contato" date,
 "origem_lead" text,
 "converted_at" timestamp with time zone,
 "next_action_text" text,
 "next_action_date" timestamp with time zone,
 "next_contact_date" timestamp with time zone,
 "client_classification" text,
 "campaign_idea_id" uuid,
 "lifetime_value" numeric(20,10) DEFAULT 0 NOT NULL,
 "paid_orders_count" integer DEFAULT 0 NOT NULL,
 "last_purchase_date" date,
 "last_payment_date" date,
 "lost_reason" text,
 "lost_reason_detail" text,
 "lost_at" timestamp with time zone,
 "phone_normalized" text,
 "whatsapp_photo_synced_at" timestamp with time zone,
 "commercial_opt_out" boolean DEFAULT false NOT NULL
);
CREATE TABLE "public"."delivery_routes" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "description" text,
 "route_type" text DEFAULT 'avulsa'::text NOT NULL,
 "status" text DEFAULT 'planejada'::text NOT NULL,
 "scheduled_date" date,
 "driver_name" text,
 "vehicle" text,
 "origin_address" text,
 "notes" text,
 "started_at" timestamp with time zone,
 "completed_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."delivery_stops" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "route_id" uuid NOT NULL,
 "contact_id" uuid,
 "order_id" uuid,
 "customer_name" text,
 "phone" text,
 "address" text NOT NULL,
 "address_number" text,
 "neighborhood" text,
 "city" text,
 "state" text,
 "zip_code" text,
 "complement" text,
 "reference_point" text,
 "latitude" numeric,
 "longitude" numeric,
 "order_index" integer DEFAULT 0 NOT NULL,
 "status" text DEFAULT 'pendente'::text NOT NULL,
 "notes" text,
 "delivery_notes" text,
 "failure_reason" text,
 "photo_url" text,
 "signature_url" text,
 "delivered_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."digital_ideas" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "title" text NOT NULL,
 "objective" text,
 "target_audience" text,
 "key_message" text,
 "kpi" text,
 "status" text DEFAULT 'estrutural'::text NOT NULL,
 "order_index" integer DEFAULT 0,
 "node_id" uuid,
 "media_urls" jsonb DEFAULT '[]'::jsonb,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "idea_type" text DEFAULT 'conteudo'::text NOT NULL,
 "product_id" uuid,
 "custom_fields" jsonb DEFAULT '[]'::jsonb,
 "custom_field_values" jsonb DEFAULT '{}'::jsonb,
 "action_tags" jsonb DEFAULT '[]'::jsonb,
 "serial_number" text,
 "seasonal_day_id" uuid,
 "seasonal_date" date
);
CREATE TABLE "public"."digital_platform_groups" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "icon" text DEFAULT '📦'::text NOT NULL,
 "order_index" integer DEFAULT 0 NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."digital_platforms" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "icon" text DEFAULT '📱'::text NOT NULL,
 "group_type" text DEFAULT 'social'::text NOT NULL,
 "aspect_ratio" text,
 "duration" text,
 "fields" text[] DEFAULT ARRAY['caption'::text, 'cta'::text],
 "checklist_template" jsonb DEFAULT '[]'::jsonb,
 "is_active" boolean DEFAULT true NOT NULL,
 "order_index" integer DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "custom_fields" jsonb DEFAULT '[]'::jsonb,
 "parent_id" uuid,
 "group_id" uuid,
 "structure_media_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
 "platform_replica" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE "public"."economic_financial_attributions" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "financial_entry_id" uuid NOT NULL,
 "order_id" uuid,
 "incident_id" uuid,
 "block" text NOT NULL,
 "subcategory" text NOT NULL,
 "effect" text DEFAULT 'COST'::text NOT NULL,
 "allocated_value" numeric NOT NULL,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "created_by" uuid
);
CREATE TABLE "public"."economic_prediction_reconciliations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "prediction_snapshot_id" uuid NOT NULL,
 "reconciliation_version" integer NOT NULL,
 "status" text NOT NULL,
 "order_id" uuid,
 "marketplace_settlement_id" uuid,
 "financial_entry_id" uuid,
 "observed_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "financial_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "comparison_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "pending_snapshot" jsonb DEFAULT '[]'::jsonb NOT NULL,
 "notes" text,
 "created_by" uuid DEFAULT auth.uid(),
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."economic_prediction_snapshots" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "snapshot_key" uuid DEFAULT gen_random_uuid() NOT NULL,
 "snapshot_schema_version" text DEFAULT '1.0.0'::text NOT NULL,
 "engine_key" text NOT NULL,
 "engine_version" text NOT NULL,
 "rule_version_id" uuid,
 "rule_version" text,
 "marketplace" text NOT NULL,
 "channel_account_id" uuid,
 "marketplace_product_mapping_id" uuid,
 "product_id" uuid,
 "variant_id" uuid,
 "commercial_presentation_id" uuid,
 "effective_at" date NOT NULL,
 "confidence" text NOT NULL,
 "input_snapshot" jsonb NOT NULL,
 "result_snapshot" jsonb NOT NULL,
 "evidence_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "pending_snapshot" jsonb DEFAULT '[]'::jsonb NOT NULL,
 "decision_note" text,
 "created_by" uuid DEFAULT auth.uid(),
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."economic_rule_versions" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "engine_key" text NOT NULL,
 "engine_version" text NOT NULL,
 "rule_key" text NOT NULL,
 "rule_version" text NOT NULL,
 "marketplace" text NOT NULL,
 "channel_account_id" uuid,
 "marketplace_product_mapping_id" uuid,
 "effective_from" date NOT NULL,
 "effective_to" date,
 "status" text DEFAULT 'active'::text NOT NULL,
 "parameters" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "source_summary" text,
 "supersedes_rule_version_id" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."fin_bank_account_observations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "account_id" uuid NOT NULL,
 "observed_on" date NOT NULL,
 "source" text NOT NULL,
 "observed_balance" numeric NOT NULL,
 "cutoff_kind" text NOT NULL,
 "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
 "recorded_by" uuid NOT NULL
);
CREATE TABLE "public"."fin_bank_statement_evidence_groups" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "account_id" uuid NOT NULL,
 "movement_date" date NOT NULL,
 "file_name" text NOT NULL,
 "file_type" text NOT NULL,
 "created_by" uuid NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "bank_rows" jsonb NOT NULL,
 "movement_snapshot" jsonb NOT NULL
);
CREATE TABLE "public"."fin_bank_statement_evidence_movements" (
 "movement_id" uuid NOT NULL,
 "group_id" uuid NOT NULL
);
CREATE TABLE "public"."fin_bank_statement_evidence_rows" (
 "hash" text NOT NULL,
 "group_id" uuid NOT NULL
);
CREATE TABLE "public"."fin_credit_card_observations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "account_id" uuid NOT NULL,
 "observed_on" date NOT NULL,
 "source" text NOT NULL,
 "total_limit" numeric,
 "available_limit" numeric,
 "observed_invoice_amount" numeric,
 "invoice_state" text DEFAULT 'unknown'::text NOT NULL,
 "closing_date" date,
 "due_date" date,
 "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
 "recorded_by" uuid NOT NULL
);
CREATE TABLE "public"."financial_accounts" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "type" text NOT NULL,
 "initial_balance" numeric DEFAULT 0 NOT NULL,
 "current_balance" numeric DEFAULT 0 NOT NULL,
 "bank_name" text,
 "agency" text,
 "account_number" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "balance_opening_date" date
);
CREATE TABLE "public"."financial_categories" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "type" text NOT NULL,
 "color" text DEFAULT '#6366f1'::text,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."financial_entries" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "type" text NOT NULL,
 "description" text NOT NULL,
 "value" numeric NOT NULL,
 "value_paid" numeric DEFAULT 0 NOT NULL,
 "due_date" date NOT NULL,
 "payment_date" date,
 "category_id" uuid,
 "account_id" uuid,
 "contact_id" uuid,
 "order_id" uuid,
 "document_number" text,
 "notes" text,
 "is_conciliated" boolean DEFAULT false NOT NULL,
 "conciliated_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "recurrence_type" text,
 "recurrence_day" integer,
 "recurrence_end_date" date,
 "recurrence_use_business_days" boolean DEFAULT false,
 "parent_entry_id" uuid,
 "original_due_date" date,
 "issue_date" date,
 "competence_date" date,
 "import_source" text,
 "import_file_name" text,
 "import_file_type" text,
 "imported_at" timestamp with time zone,
 "imported_by" text,
 "import_hash" text,
 "recurrence_series_id" uuid,
 "recurrence_sequence" integer,
 "import_external_id" text,
 "payment_method" text,
 "sales_channel" text,
 "marketplace_account" text,
 "platform_id" uuid,
 "channel_account_id" uuid,
 "purchase_order_id" uuid,
 "purchase_installment_number" integer,
 "lifecycle_status" text DEFAULT 'active'::text NOT NULL,
 "cancelled_at" timestamp with time zone,
 "cancelled_reason" text,
 "import_transaction_date" date,
 "external_freight_purchase_order_id" uuid,
 "value_supplier_credit" numeric(20,2) DEFAULT 0 NOT NULL,
 "value_historical_settlement" numeric(20,2) DEFAULT 0 NOT NULL
);
CREATE TABLE "public"."financial_movements" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "entry_id" uuid NOT NULL,
 "account_id" uuid,
 "value" numeric NOT NULL,
 "movement_date" date DEFAULT CURRENT_DATE NOT NULL,
 "notes" text,
 "created_by" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "import_hash" text,
 "import_source" text,
 "import_external_id" text,
 "imported_at" timestamp with time zone,
 "import_file_name" text,
 "import_file_type" text,
 "imported_by" text
);
CREATE TABLE "public"."financial_order_links" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "order_id" uuid NOT NULL,
 "financial_entry_id" uuid NOT NULL,
 "allocated_value" numeric NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."financial_salary_terms" (
 "contact_id" uuid NOT NULL,
 "revision" integer NOT NULL,
 "mode" text NOT NULL,
 "monthly_amount" numeric,
 "effective_from" date,
 "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
 "recorded_by" uuid
);
CREATE TABLE "public"."glucodry_sealed_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "event_key" text NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "movement_type" text NOT NULL,
 "sacks" integer NOT NULL,
 "previous_balance" integer NOT NULL,
 "new_balance" integer NOT NULL,
 "reference_type" text NOT NULL,
 "reference_id" uuid,
 "notes" text,
 "created_by" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."inventory" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "product_id" uuid NOT NULL,
 "quantity" numeric(20,10) DEFAULT 0 NOT NULL,
 "location" text DEFAULT 'Fábrica'::text NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "location_id" uuid,
 "variant_id" uuid
);
CREATE TABLE "public"."inventory_movements" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "product_id" uuid NOT NULL,
 "movement_type" text NOT NULL,
 "quantity" numeric(20,10) NOT NULL,
 "previous_balance" numeric(20,10) DEFAULT 0 NOT NULL,
 "new_balance" numeric(20,10) DEFAULT 0 NOT NULL,
 "reference_type" text,
 "reference_id" uuid,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "created_by" text,
 "from_location" text,
 "to_location" text,
 "location" text,
 "event_key" text,
 "variant_id" uuid
);
CREATE TABLE "public"."invoices" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "invoice_number" text,
 "invoice_type" text DEFAULT 'NFe'::text NOT NULL,
 "status" text DEFAULT 'pendente'::text NOT NULL,
 "order_id" uuid,
 "contact_id" uuid,
 "customer_name" text,
 "value" numeric DEFAULT 0 NOT NULL,
 "issue_date" date,
 "access_key" text,
 "xml_url" text,
 "pdf_url" text,
 "notes" text,
 "cancellation_reason" text,
 "cancelled_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "operation_nature" text
);
CREATE TABLE "public"."maltodextrina_sealed_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "event_key" text NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "movement_type" text NOT NULL,
 "sacks" integer NOT NULL,
 "previous_balance" integer NOT NULL,
 "new_balance" integer NOT NULL,
 "reference_type" text NOT NULL,
 "reference_id" uuid NOT NULL,
 "notes" text,
 "created_by" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."marketplace_product_mappings" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "marketplace" text NOT NULL,
 "marketplace_account" text NOT NULL,
 "external_item_key" text NOT NULL,
 "external_product_title" text,
 "external_variation" text,
 "product_id" uuid,
 "physical_multiplier" numeric DEFAULT 1 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "channel_account_id" uuid,
 "variant_id" uuid,
 "external_item_id" text,
 "external_model_id" text
);
CREATE TABLE "public"."marketplace_settlement_orders" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "settlement_id" uuid NOT NULL,
 "order_id" uuid NOT NULL,
 "gross_value" numeric DEFAULT 0 NOT NULL,
 "fee_value" numeric DEFAULT 0 NOT NULL,
 "net_value" numeric DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."marketplace_settlements" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "marketplace" text NOT NULL,
 "marketplace_account" text,
 "financial_account_id" uuid,
 "settlement_date" date NOT NULL,
 "gross_value" numeric DEFAULT 0 NOT NULL,
 "fee_value" numeric DEFAULT 0 NOT NULL,
 "net_value" numeric DEFAULT 0 NOT NULL,
 "status" text DEFAULT 'rascunho'::text NOT NULL,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "platform_id" uuid,
 "channel_account_id" uuid
);
CREATE TABLE "public"."nodes" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "parent_id" uuid,
 "title" text NOT NULL,
 "color" text NOT NULL,
 "is_visible" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "media_urls" jsonb DEFAULT '[]'::jsonb,
 "order_index" integer DEFAULT 0 NOT NULL,
 "node_type" text,
 "responsible_user_id" uuid,
 "is_active" boolean DEFAULT true NOT NULL
);
CREATE TABLE "public"."operational_incidents" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "area" text NOT NULL,
 "incident_type" text NOT NULL,
 "status" text DEFAULT 'open'::text NOT NULL,
 "severity" text DEFAULT 'warning'::text NOT NULL,
 "title" text NOT NULL,
 "description" text,
 "source_type" text,
 "source_id" uuid,
 "source_item_id" uuid,
 "product_id" uuid,
 "variant_id" uuid,
 "expected_quantity" numeric,
 "applied_quantity" numeric DEFAULT 0 NOT NULL,
 "pending_quantity" numeric DEFAULT 0 NOT NULL,
 "unit" text,
 "event_key" text,
 "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "created_by" uuid,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "resolved_at" timestamp with time zone,
 "resolved_by" uuid,
 "resolution_note" text
);
CREATE TABLE "public"."order_items" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "order_id" uuid NOT NULL,
 "product_id" uuid NOT NULL,
 "quantity" integer DEFAULT 1 NOT NULL,
 "unit_price" numeric(20,10),
 "notes" text,
 "variant_id" uuid,
 "commercial_presentation_id" uuid,
 "commercial_presentation_name" text,
 "commercial_unit_label" text,
 "commercial_conversion_factor" numeric,
 "commercial_quantity" numeric,
 "physical_unit_label" text,
 "commercial_group_id" uuid
);
CREATE TABLE "public"."orders" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "order_number" text,
 "customer_name" text,
 "customer_contact" text,
 "channel" text DEFAULT 'direto'::text,
 "status" text DEFAULT 'pendente'::text NOT NULL,
 "total_value" numeric(10,2),
 "order_date" date DEFAULT CURRENT_DATE NOT NULL,
 "due_date" date,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "deleted_at" timestamp with time zone,
 "contact_id" uuid,
 "production_date" date,
 "delivery_date" date,
 "production_notes" text,
 "order_type" text DEFAULT 'production'::text NOT NULL,
 "financial_due_date" date,
 "payment_status" text DEFAULT 'pendente'::text NOT NULL,
 "payment_method" text,
 "financial_account_id" uuid,
 "discount_amount" numeric DEFAULT 0 NOT NULL,
 "shipping_amount" numeric DEFAULT 0 NOT NULL,
 "marketplace_account" text,
 "delivery_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "marketplace_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "channel_account_id" uuid,
 "sale_origin" text,
 "sale_request_key" uuid,
 "internal_order_number" text NOT NULL,
 "operational_status" text DEFAULT 'todo'::text NOT NULL,
 "operational_destination" text,
 "logistics_mode" text,
 "operational_destination_details" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE "public"."p2_four_sealed_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "event_key" text NOT NULL,
 "product_id" uuid NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "physical_state" text NOT NULL,
 "operation" text NOT NULL,
 "units" integer NOT NULL,
 "previous_balance" integer NOT NULL,
 "new_balance" integer NOT NULL,
 "reference_type" text NOT NULL,
 "reference_id" uuid NOT NULL,
 "physical_evidence_reference" text NOT NULL,
 "created_by" uuid,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."p2_four_sealed_stock" (
 "product_id" uuid NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "physical_state" text NOT NULL,
 "units" integer DEFAULT 0 NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."processes" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "unit" text DEFAULT 'un'::text NOT NULL,
 "value_per_unit" numeric(20,10) DEFAULT 0 NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "description" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."product_categories" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "color" text,
 "order_index" integer DEFAULT 0 NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "attribute_schema" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE "public"."product_variants" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "product_id" uuid NOT NULL,
 "sku" text NOT NULL,
 "variant_name" text NOT NULL,
 "attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "unit" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "cost_override" numeric(20,10),
 "price_override" numeric(20,10),
 "weight_g" numeric(20,10),
 "height_cm" numeric(20,10),
 "width_cm" numeric(20,10),
 "length_cm" numeric(20,10),
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."production_closing_financial_entries" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "closing_id" uuid NOT NULL,
 "employee_name" text NOT NULL,
 "financial_entry_id" uuid NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "salary_attribution_kind" text,
 "salary_attributed_value" numeric
);
CREATE TABLE "public"."production_closing_items" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "closing_id" uuid NOT NULL,
 "employee_name" text NOT NULL,
 "process_id" uuid,
 "total_quantity" numeric DEFAULT 0 NOT NULL,
 "total_value" numeric DEFAULT 0 NOT NULL,
 "employee_user_id" uuid,
 "process_name_snapshot" text
);
CREATE TABLE "public"."production_closing_sources" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "closing_id" uuid NOT NULL,
 "source_type" text NOT NULL,
 "source_id" uuid NOT NULL,
 "source_date" date NOT NULL,
 "employee_name" text NOT NULL,
 "employee_user_id" uuid,
 "process_id" uuid,
 "process_name_snapshot" text NOT NULL,
 "quantity" numeric DEFAULT 0 NOT NULL,
 "total_value" numeric DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."production_closings" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "start_date" date NOT NULL,
 "end_date" date NOT NULL,
 "status" text DEFAULT 'aberto'::text NOT NULL,
 "total_value" numeric DEFAULT 0 NOT NULL,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "closed_at" timestamp with time zone,
 "salary_only" boolean DEFAULT false NOT NULL,
 "salary_complemented" boolean DEFAULT false NOT NULL
);
CREATE TABLE "public"."production_salary_assessments" (
 "closing_id" uuid NOT NULL,
 "competence_start" date NOT NULL,
 "plan" jsonb NOT NULL,
 "confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
 "confirmed_by" uuid NOT NULL,
 "complements" jsonb DEFAULT '[]'::jsonb NOT NULL
);
CREATE TABLE "public"."production_salary_card_allocations" (
 "id" uuid NOT NULL,
 "target_entry_id" uuid NOT NULL,
 "source_entry_id" uuid NOT NULL,
 "amount" numeric NOT NULL,
 "target_gross" numeric NOT NULL,
 "source_use_date" date NOT NULL,
 "reason" text NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "created_by" uuid NOT NULL,
 "reversed_at" timestamp with time zone,
 "reversed_by" uuid,
 "reversal_reason" text,
 "source_kind" text DEFAULT 'card'::text NOT NULL
);
CREATE TABLE "public"."production_salary_contact_links" (
 "employee_user_id" uuid NOT NULL,
 "contact_id" uuid NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."products" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "sku" text NOT NULL,
 "name" text NOT NULL,
 "description" text,
 "unit" text DEFAULT 'un'::text,
 "min_stock" integer DEFAULT 0,
 "cost" numeric(20,10),
 "price" numeric(20,10),
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "deleted_at" timestamp with time zone,
 "category" text,
 "attributes" jsonb DEFAULT '{}'::jsonb,
 "media_urls" jsonb DEFAULT '[]'::jsonb,
 "cover_image_url" text,
 "expiry_days" integer,
 "height_cm" numeric(20,10),
 "width_cm" numeric(20,10),
 "length_cm" numeric(20,10),
 "weight_g" numeric(20,10),
 "family_id" uuid,
 "variation_mode" text DEFAULT 'sem_variacao'::text NOT NULL,
 "is_purchased" boolean DEFAULT false NOT NULL,
 "is_manufactured" boolean DEFAULT false NOT NULL,
 "is_intermediate" boolean DEFAULT false NOT NULL
);
CREATE TABLE "public"."purchase_final_closure_items" (
 "purchase_order_item_id" uuid NOT NULL,
 "purchase_order_id" uuid NOT NULL,
 "ordered_qty" numeric NOT NULL,
 "received_qty" numeric NOT NULL,
 "not_delivered_qty" numeric NOT NULL,
 "unit_price" numeric(20,2) NOT NULL
);
CREATE TABLE "public"."purchase_final_closures" (
 "purchase_order_id" uuid NOT NULL,
 "reason" text NOT NULL,
 "effective_amount" numeric(20,2) NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "created_by" uuid DEFAULT auth.uid()
);
CREATE TABLE "public"."purchase_order_items" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "purchase_order_id" uuid NOT NULL,
 "product_id" uuid NOT NULL,
 "variant_id" uuid,
 "purchase_presentation_id" uuid,
 "ordered_purchase_qty" numeric NOT NULL,
 "purchase_unit_label" text NOT NULL,
 "conversion_factor" numeric NOT NULL,
 "stock_unit_label" text NOT NULL,
 "unit_price" numeric,
 "presentation_snapshot" jsonb NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "planning_source" text,
 "planning_context" jsonb
);
CREATE TABLE "public"."purchase_orders" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "supplier_contact_id" uuid NOT NULL,
 "status" text DEFAULT 'rascunho'::text NOT NULL,
 "ordered_at" timestamp with time zone,
 "expected_at" date,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "internal_purchase_number" text,
 "freight_amount" numeric DEFAULT 0 NOT NULL,
 "billing_status" text DEFAULT 'pending'::text NOT NULL,
 "billed_at" timestamp with time zone
);
CREATE TABLE "public"."purchase_presentations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "product_id" uuid NOT NULL,
 "variant_id" uuid,
 "name" text NOT NULL,
 "purchase_unit_label" text NOT NULL,
 "stock_unit_label" text NOT NULL,
 "conversion_factor" numeric NOT NULL,
 "is_approximate" boolean DEFAULT false NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."purchase_receipt_items" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "purchase_receipt_id" uuid NOT NULL,
 "purchase_order_item_id" uuid NOT NULL,
 "received_purchase_qty" numeric NOT NULL,
 "operational_received_qty" numeric NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."purchase_receipts" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "purchase_order_id" uuid NOT NULL,
 "status" text DEFAULT 'draft'::text NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "received_at" timestamp with time zone,
 "confirmed_at" timestamp with time zone,
 "confirmed_by" uuid,
 "notes" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."seasonal_days" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "color" text DEFAULT '#F59E0B'::text NOT NULL,
 "importance" integer DEFAULT 2 NOT NULL,
 "recurrence_type" text DEFAULT 'fixed'::text NOT NULL,
 "month" integer,
 "day" integer,
 "end_month" integer,
 "end_day" integer,
 "nth_occurrence" integer,
 "weekday" integer,
 "prep_days" integer DEFAULT 0 NOT NULL,
 "reminders" jsonb DEFAULT '[]'::jsonb,
 "auto_tasks" boolean DEFAULT false NOT NULL,
 "auto_task_templates" jsonb DEFAULT '[]'::jsonb,
 "notes" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."service_conversations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "platform_id" uuid,
 "contact_name" text,
 "contact_handle" text,
 "contact_avatar_url" text,
 "status" text DEFAULT 'open'::text NOT NULL,
 "funnel_stage" text DEFAULT 'lead'::text NOT NULL,
 "last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
 "last_message_preview" text,
 "unread_count" integer DEFAULT 0 NOT NULL,
 "auto_reply_enabled" boolean DEFAULT false NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "sales_channels" jsonb DEFAULT '[]'::jsonb,
 "contact_id" uuid,
 "attendance_state" text,
 "needs_reply" boolean DEFAULT false NOT NULL,
 "return_at" timestamp with time zone,
 "resolved_at" timestamp with time zone,
 "last_inbound_at" timestamp with time zone,
 "last_outbound_at" timestamp with time zone,
 "channel" text DEFAULT 'whatsapp'::text NOT NULL,
 "assigned_to" uuid
);
CREATE TABLE "public"."storage_locations" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "description" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "public"."trufa_pack_sealed_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "event_key" text NOT NULL,
 "variant_id" uuid NOT NULL,
 "storage_location_id" uuid NOT NULL,
 "direction" text NOT NULL,
 "packs" integer NOT NULL,
 "packs_before" integer NOT NULL,
 "packs_after" integer NOT NULL,
 "units_before" numeric NOT NULL,
 "units_after" numeric NOT NULL,
 "reference_id" uuid NOT NULL,
 "actor_id" uuid NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "auth"."users" ADD CONSTRAINT "users_email_change_confirm_status_check" CHECK (((email_change_confirm_status >= 0) AND (email_change_confirm_status <= 2)));
ALTER TABLE "auth"."users" ADD CONSTRAINT "users_phone_key" UNIQUE (phone);
ALTER TABLE "auth"."users" ADD CONSTRAINT "users_pkey" PRIMARY KEY (id);
ALTER TABLE "auth"."identities" ADD CONSTRAINT "identities_pkey" PRIMARY KEY (id);
ALTER TABLE "auth"."identities" ADD CONSTRAINT "identities_provider_id_provider_unique" UNIQUE (provider_id, provider);
ALTER TABLE "auth"."sessions" ADD CONSTRAINT "sessions_pkey" PRIMARY KEY (id);
ALTER TABLE "auth"."sessions" ADD CONSTRAINT "sessions_scopes_length" CHECK ((char_length(scopes) <= 4096));
ALTER TABLE "auth"."oauth_clients" ADD CONSTRAINT "oauth_clients_client_name_length" CHECK ((char_length(client_name) <= 1024));
ALTER TABLE "auth"."oauth_clients" ADD CONSTRAINT "oauth_clients_client_uri_length" CHECK ((char_length(client_uri) <= 2048));
ALTER TABLE "auth"."oauth_clients" ADD CONSTRAINT "oauth_clients_logo_uri_length" CHECK ((char_length(logo_uri) <= 2048));
ALTER TABLE "auth"."oauth_clients" ADD CONSTRAINT "oauth_clients_pkey" PRIMARY KEY (id);
ALTER TABLE "auth"."oauth_clients" ADD CONSTRAINT "oauth_clients_token_endpoint_auth_method_check" CHECK ((token_endpoint_auth_method = ANY (ARRAY['client_secret_basic'::text, 'client_secret_post'::text, 'none'::text])));
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_pkey" PRIMARY KEY (id);
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_revoked_after_granted" CHECK (((revoked_at IS NULL) OR (revoked_at >= granted_at)));
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_scopes_length" CHECK ((char_length(scopes) <= 2048));
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_scopes_not_empty" CHECK ((char_length(TRIM(BOTH FROM scopes)) > 0));
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_user_client_unique" UNIQUE (user_id, client_id);
ALTER TABLE "public"."nodes" ADD CONSTRAINT "nodes_color_check" CHECK ((color = ANY (ARRAY['roxo'::text, 'vermelho'::text, 'amarelo'::text, 'verde'::text])));
ALTER TABLE "public"."nodes" ADD CONSTRAINT "nodes_node_type_check" CHECK (((node_type IS NULL) OR (node_type = ANY (ARRAY['root'::text, 'area'::text, 'team'::text, 'function'::text]))));
ALTER TABLE "public"."nodes" ADD CONSTRAINT "nodes_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."products" ADD CONSTRAINT "products_intermediate_requires_manufactured_check" CHECK (((NOT is_intermediate) OR is_manufactured));
ALTER TABLE "public"."products" ADD CONSTRAINT "products_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."products" ADD CONSTRAINT "products_sku_key" UNIQUE (sku);
ALTER TABLE "public"."products" ADD CONSTRAINT "products_variation_mode_check" CHECK ((variation_mode = ANY (ARRAY['sem_variacao'::text, 'variacoes_fisicas'::text])));
ALTER TABLE "public"."inventory" ADD CONSTRAINT "inventory_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."inventory" ADD CONSTRAINT "inventory_product_variant_location_unique" UNIQUE NULLS NOT DISTINCT (product_id, variant_id, location);
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_operational_destination_check" CHECK (((operational_destination IS NULL) OR (operational_destination = ANY (ARRAY['retirada_fabrica'::text, 'transportadora'::text, 'entrega_propria'::text, 'uber_entrega'::text, 'correios'::text, 'marketplace_logistica'::text, 'academia_ponto_logistico'::text, 'outro'::text]))));
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_operational_status_check" CHECK ((operational_status = ANY (ARRAY['todo'::text, 'preparing'::text, 'finalized'::text, 'cancelled'::text])));
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pendente'::text, 'pago'::text, 'parcial'::text]))) NOT VALID;
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_commercial_snapshot_check" CHECK ((((commercial_presentation_id IS NULL) AND (commercial_presentation_name IS NULL) AND (commercial_unit_label IS NULL) AND (commercial_conversion_factor IS NULL) AND (commercial_quantity IS NULL) AND (physical_unit_label IS NULL)) OR ((commercial_presentation_name IS NOT NULL) AND (commercial_unit_label IS NOT NULL) AND (physical_unit_label IS NOT NULL) AND (commercial_conversion_factor > (0)::numeric) AND (commercial_quantity > (0)::numeric) AND ((quantity)::numeric = (commercial_quantity * commercial_conversion_factor)))));
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."contacts" ADD CONSTRAINT "contacts_funnel_status_canonical" CHECK ((funnel_status = ANY (ARRAY['novo_lead'::text, 'contato_realizado'::text, 'proposta_enviada'::text, 'negociacao'::text, 'fechado'::text, 'pos_venda'::text, 'cadencia'::text, 'perdido'::text]))) NOT VALID;
ALTER TABLE "public"."contacts" ADD CONSTRAINT "contacts_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."contacts" ADD CONSTRAINT "contacts_type_check" CHECK ((type = ANY (ARRAY['cliente'::text, 'fornecedor'::text])));
ALTER TABLE "public"."inventory_movements" ADD CONSTRAINT "inventory_movements_movement_type_check" CHECK ((movement_type = ANY (ARRAY['in'::text, 'out'::text, 'transfer'::text, 'reserve'::text, 'consume'::text, 'adjust'::text])));
ALTER TABLE "public"."inventory_movements" ADD CONSTRAINT "inventory_movements_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."storage_locations" ADD CONSTRAINT "storage_locations_name_key" UNIQUE (name);
ALTER TABLE "public"."storage_locations" ADD CONSTRAINT "storage_locations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."processes" ADD CONSTRAINT "processes_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."production_closings" ADD CONSTRAINT "production_closing_salary_only_zero" CHECK (((NOT salary_only) OR (total_value = (0)::numeric)));
ALTER TABLE "public"."production_closings" ADD CONSTRAINT "production_closings_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."production_closing_items" ADD CONSTRAINT "production_closing_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."app_users" ADD CONSTRAINT "app_users_access_model_check" CHECK ((access_model = ANY (ARRAY['legacy'::text, 'scoped'::text])));
ALTER TABLE "public"."app_users" ADD CONSTRAINT "app_users_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."financial_categories" ADD CONSTRAINT "financial_categories_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."financial_categories" ADD CONSTRAINT "financial_categories_type_check" CHECK ((type = ANY (ARRAY['pagar'::text, 'receber'::text, 'ambos'::text])));
ALTER TABLE "public"."financial_accounts" ADD CONSTRAINT "financial_accounts_balance_opening_cash_only" CHECK (((balance_opening_date IS NULL) OR (type = ANY (ARRAY['banco'::text, 'caixa'::text]))));
ALTER TABLE "public"."financial_accounts" ADD CONSTRAINT "financial_accounts_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."financial_accounts" ADD CONSTRAINT "financial_accounts_type_check" CHECK ((type = ANY (ARRAY['caixa'::text, 'banco'::text, 'cartao'::text])));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_cancellation_consistency_check" CHECK ((((lifecycle_status = 'active'::text) AND (cancelled_at IS NULL)) OR ((lifecycle_status = 'cancelled'::text) AND (cancelled_at IS NOT NULL))));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_external_freight_exclusive_check" CHECK (((external_freight_purchase_order_id IS NULL) OR ((type = 'pagar'::text) AND (purchase_order_id IS NULL) AND (purchase_installment_number IS NULL) AND (order_id IS NULL) AND (value > (0)::numeric))));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_lifecycle_status_check" CHECK ((lifecycle_status = ANY (ARRAY['active'::text, 'cancelled'::text])));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_purchase_installment_check" CHECK ((((purchase_order_id IS NULL) AND (purchase_installment_number IS NULL)) OR ((purchase_order_id IS NOT NULL) AND (purchase_installment_number IS NOT NULL) AND (purchase_installment_number > 0))));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_purchase_order_type_check" CHECK (((purchase_order_id IS NULL) OR (type = 'pagar'::text)));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_type_check" CHECK ((type = ANY (ARRAY['pagar'::text, 'receber'::text])));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_value_historical_settlement_check" CHECK ((value_historical_settlement >= (0)::numeric));
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_value_supplier_credit_check" CHECK ((value_supplier_credit >= (0)::numeric));
ALTER TABLE "public"."financial_movements" ADD CONSTRAINT "fin_e3_movement_import_identity" CHECK (((import_hash IS NULL) OR ((account_id IS NOT NULL) AND (import_source = 'extrato_arquivo'::text) AND (import_source IS NOT NULL) AND (import_hash ~ '^[a-f0-9]{64}$'::text) AND (imported_at IS NOT NULL))));
ALTER TABLE "public"."financial_movements" ADD CONSTRAINT "financial_movements_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."financial_movements" ADD CONSTRAINT "financial_movements_value_positive" CHECK ((value > (0)::numeric)) NOT VALID;
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_day_check" CHECK (((day >= 1) AND (day <= 31)));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_end_day_check" CHECK (((end_day >= 1) AND (end_day <= 31)));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_end_month_check" CHECK (((end_month >= 1) AND (end_month <= 12)));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_importance_check" CHECK (((importance >= 1) AND (importance <= 3)));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_month_check" CHECK (((month >= 1) AND (month <= 12)));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_nth_occurrence_check" CHECK (((nth_occurrence >= '-1'::integer) AND (nth_occurrence <= 5)));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_recurrence_type_check" CHECK ((recurrence_type = ANY (ARRAY['fixed'::text, 'nth_weekday'::text, 'range'::text])));
ALTER TABLE "public"."seasonal_days" ADD CONSTRAINT "seasonal_days_weekday_check" CHECK (((weekday >= 0) AND (weekday <= 6)));
ALTER TABLE "public"."digital_ideas" ADD CONSTRAINT "digital_ideas_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."digital_ideas" ADD CONSTRAINT "digital_ideas_status_check" CHECK ((status = ANY (ARRAY['estrutural'::text, 'andamento'::text, 'pendente'::text, 'concluido'::text])));
ALTER TABLE "public"."digital_platforms" ADD CONSTRAINT "digital_platforms_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."digital_platform_groups" ADD CONSTRAINT "digital_platform_groups_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."service_conversations" ADD CONSTRAINT "service_conversations_attendance_state_check" CHECK (((attendance_state IS NULL) OR (attendance_state = ANY (ARRAY['resolvido'::text, 'aguardando_cliente'::text, 'retornar_em'::text, 'responder'::text, 'em_atendimento'::text, 'concluido'::text]))));
ALTER TABLE "public"."service_conversations" ADD CONSTRAINT "service_conversations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."contact_history" ADD CONSTRAINT "contact_history_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."contact_tags" ADD CONSTRAINT "contact_tags_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_contact_id_tag_id_key" UNIQUE (contact_id, tag_id);
ALTER TABLE "public"."contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."contact_activities" ADD CONSTRAINT "contact_activities_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."delivery_routes" ADD CONSTRAINT "delivery_routes_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."delivery_stops" ADD CONSTRAINT "delivery_stops_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."invoices" ADD CONSTRAINT "invoices_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."product_categories" ADD CONSTRAINT "product_categories_name_key" UNIQUE (name);
ALTER TABLE "public"."product_categories" ADD CONSTRAINT "product_categories_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."marketplace_settlements" ADD CONSTRAINT "marketplace_settlements_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."marketplace_settlements" ADD CONSTRAINT "marketplace_settlements_status_check" CHECK ((status = ANY (ARRAY['rascunho'::text, 'conciliado'::text])));
ALTER TABLE "public"."marketplace_settlement_orders" ADD CONSTRAINT "marketplace_settlement_orders_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."marketplace_settlement_orders" ADD CONSTRAINT "marketplace_settlement_orders_settlement_id_order_id_key" UNIQUE (settlement_id, order_id);
ALTER TABLE "public"."financial_order_links" ADD CONSTRAINT "financial_order_links_allocated_value_check" CHECK ((allocated_value > (0)::numeric));
ALTER TABLE "public"."financial_order_links" ADD CONSTRAINT "financial_order_links_order_id_financial_entry_id_key" UNIQUE (order_id, financial_entry_id);
ALTER TABLE "public"."financial_order_links" ADD CONSTRAINT "financial_order_links_order_id_key" UNIQUE (order_id);
ALTER TABLE "public"."financial_order_links" ADD CONSTRAINT "financial_order_links_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_mapping_official_identity_pair_chk" CHECK ((((external_item_id IS NULL) AND (external_model_id IS NULL)) OR ((marketplace = 'shopee'::text) AND (channel_account_id IS NOT NULL) AND (external_item_id ~ '^[0-9]{1,30}$'::text) AND (external_model_id ~ '^[0-9]{1,30}$'::text))));
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_product_mappings_marketplace_marketplace_accoun_key" UNIQUE (marketplace, marketplace_account, external_item_key);
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_product_mappings_physical_multiplier_check" CHECK ((physical_multiplier > (0)::numeric));
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_product_mappings_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."product_variants" ADD CONSTRAINT "product_variants_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."product_variants" ADD CONSTRAINT "product_variants_sku_check" CHECK ((btrim(sku) <> ''::text));
ALTER TABLE "public"."product_variants" ADD CONSTRAINT "product_variants_sku_key" UNIQUE (sku);
ALTER TABLE "public"."product_variants" ADD CONSTRAINT "product_variants_variant_name_check" CHECK ((btrim(variant_name) <> ''::text));
ALTER TABLE "public"."channel_accounts" ADD CONSTRAINT "channel_accounts_name_check" CHECK ((btrim(name) <> ''::text));
ALTER TABLE "public"."channel_accounts" ADD CONSTRAINT "channel_accounts_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."purchase_orders" ADD CONSTRAINT "purchase_orders_billing_status_check" CHECK ((billing_status = ANY (ARRAY['pending'::text, 'invoiced'::text])));
ALTER TABLE "public"."purchase_orders" ADD CONSTRAINT "purchase_orders_freight_amount_check" CHECK ((freight_amount >= (0)::numeric));
ALTER TABLE "public"."purchase_orders" ADD CONSTRAINT "purchase_orders_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."purchase_orders" ADD CONSTRAINT "purchase_orders_status_check" CHECK ((status = ANY (ARRAY['rascunho'::text, 'confirmado'::text, 'em_transito'::text, 'parcialmente_recebido'::text, 'recebido'::text, 'cancelado'::text])));
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_conversion_factor_check" CHECK ((conversion_factor > (0)::numeric));
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_name_check" CHECK ((btrim(name) <> ''::text));
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_purchase_unit_label_check" CHECK ((btrim(purchase_unit_label) <> ''::text));
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_stock_unit_label_check" CHECK ((btrim(stock_unit_label) <> ''::text));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_conversion_factor_check" CHECK ((conversion_factor > (0)::numeric));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_ordered_purchase_qty_check" CHECK ((ordered_purchase_qty > (0)::numeric));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_planning_origin_check" CHECK ((((planning_source IS NULL) AND (planning_context IS NULL)) OR ((planning_source = 'mrp'::text) AND (planning_context IS NOT NULL))));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_presentation_snapshot_check" CHECK (((jsonb_typeof(presentation_snapshot) = 'object'::text) AND (presentation_snapshot ?& ARRAY['presentation_id'::text, 'name'::text, 'purchase_unit_label'::text, 'stock_unit_label'::text, 'conversion_factor'::text, 'is_approximate'::text])));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_unit_label_check" CHECK ((btrim(purchase_unit_label) <> ''::text));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_stock_unit_label_check" CHECK ((btrim(stock_unit_label) <> ''::text));
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_unit_price_check" CHECK (((unit_price IS NULL) OR (unit_price >= (0)::numeric)));
ALTER TABLE "public"."purchase_receipts" ADD CONSTRAINT "purchase_receipts_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."purchase_receipts" ADD CONSTRAINT "purchase_receipts_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'confirmed'::text, 'cancelled'::text])));
ALTER TABLE "public"."purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_one_line_per_order_item" UNIQUE (purchase_receipt_id, purchase_order_item_id);
ALTER TABLE "public"."purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_operational_received_qty_check" CHECK ((operational_received_qty > (0)::numeric));
ALTER TABLE "public"."purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_received_purchase_qty_check" CHECK ((received_purchase_qty > (0)::numeric));
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentation_mode_check" CHECK ((composition_mode = ANY (ARRAY['single'::text, 'composite'::text])));
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentations_commercial_unit_label_check" CHECK ((btrim(commercial_unit_label) <> ''::text));
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentations_conversion_factor_check" CHECK ((conversion_factor > (0)::numeric));
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentations_name_check" CHECK ((btrim(name) <> ''::text));
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."production_closing_sources" ADD CONSTRAINT "production_closing_sources_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."production_closing_sources" ADD CONSTRAINT "production_closing_sources_source_type_check" CHECK ((source_type = ANY (ARRAY['production_entry'::text, 'production_fact_process_entry'::text, 'production_log'::text])));
ALTER TABLE "public"."production_closing_sources" ADD CONSTRAINT "production_closing_sources_source_type_source_id_key" UNIQUE (source_type, source_id);
ALTER TABLE "public"."production_closing_financial_entries" ADD CONSTRAINT "production_closing_financial_entr_salary_attributed_value_check" CHECK (((salary_attributed_value > (0)::numeric) AND (salary_attributed_value = round(salary_attributed_value, 2))));
ALTER TABLE "public"."production_closing_financial_entries" ADD CONSTRAINT "production_closing_financial_entr_salary_attribution_kind_check" CHECK ((salary_attribution_kind = ANY (ARRAY['balance'::text, 'cash'::text, 'card'::text])));
ALTER TABLE "public"."production_closing_financial_entries" ADD CONSTRAINT "production_closing_financial_entries_financial_entry_id_key" UNIQUE (financial_entry_id);
ALTER TABLE "public"."production_closing_financial_entries" ADD CONSTRAINT "production_closing_financial_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_area_check" CHECK ((area = ANY (ARRAY['production'::text, 'separation'::text, 'receiving'::text, 'inventory'::text, 'purchases'::text, 'other'::text])));
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_pending_quantity_check" CHECK ((pending_quantity >= (0)::numeric));
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_severity_check" CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text, 'critical'::text])));
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_status_check" CHECK ((status = ANY (ARRAY['open'::text, 'in_review'::text, 'resolved'::text, 'dismissed'::text])));
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_check" CHECK (((effective_to IS NULL) OR (effective_to >= effective_from)));
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_engine_key_rule_key_rule_version_cha_key" UNIQUE (engine_key, rule_key, rule_version, channel_account_id, marketplace_product_mapping_id);
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'retired'::text])));
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_confidence_check" CHECK ((confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text])));
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_snapshot_key_key" UNIQUE (snapshot_key);
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconcili_prediction_snapshot_id_reconc_key" UNIQUE (prediction_snapshot_id, reconciliation_version);
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconciliations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconciliations_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'partial'::text, 'reconciled'::text, 'inconclusive'::text])));
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_allocated_value_check" CHECK ((allocated_value >= (0)::numeric));
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_block_check" CHECK ((block = ANY (ARRAY['B6'::text, 'B7'::text])));
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_effect_check" CHECK ((effect = ANY (ARRAY['COST'::text, 'RECOVERY'::text, 'BENEFIT'::text])));
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_subcategory_check" CHECK ((btrim(subcategory) <> ''::text));
ALTER TABLE "public"."purchase_final_closures" ADD CONSTRAINT "purchase_final_closures_effective_amount_check" CHECK ((effective_amount > (0)::numeric));
ALTER TABLE "public"."purchase_final_closures" ADD CONSTRAINT "purchase_final_closures_pkey" PRIMARY KEY (purchase_order_id);
ALTER TABLE "public"."purchase_final_closures" ADD CONSTRAINT "purchase_final_closures_reason_check" CHECK ((length(TRIM(BOTH FROM reason)) >= 5));
ALTER TABLE "public"."purchase_final_closure_items" ADD CONSTRAINT "purchase_final_closure_items_not_delivered_qty_check" CHECK ((not_delivered_qty >= (0)::numeric));
ALTER TABLE "public"."purchase_final_closure_items" ADD CONSTRAINT "purchase_final_closure_items_pkey" PRIMARY KEY (purchase_order_item_id);
ALTER TABLE "public"."glucodry_sealed_events" ADD CONSTRAINT "glucodry_sealed_events_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."glucodry_sealed_events" ADD CONSTRAINT "glucodry_sealed_events_movement_type_check" CHECK ((movement_type = ANY (ARRAY['in'::text, 'out'::text])));
ALTER TABLE "public"."glucodry_sealed_events" ADD CONSTRAINT "glucodry_sealed_events_new_balance_check" CHECK ((new_balance >= 0));
ALTER TABLE "public"."glucodry_sealed_events" ADD CONSTRAINT "glucodry_sealed_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."glucodry_sealed_events" ADD CONSTRAINT "glucodry_sealed_events_sacks_check" CHECK ((sacks > 0));
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "cb3_event_cover" CHECK ((variant_id = ANY (ARRAY['f6588f52-6e28-4ce9-b492-a95c847d5c0c'::uuid, '1a3d59a6-4712-4afd-811a-5a72aad76fa9'::uuid])));
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_movement_type_check" CHECK ((movement_type = ANY (ARRAY['in'::text, 'out'::text])));
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_new_balance_check" CHECK ((new_balance >= 0));
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_sacks_check" CHECK ((sacks > 0));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "am2_conservation" CHECK ((((reference_type = ANY (ARRAY['purchase_receipt'::text, 'order_stock_event'::text])) AND (grams_delta = (0)::numeric)) OR ((reference_type <> ALL (ARRAY['purchase_receipt'::text, 'order_stock_event'::text])) AND (((movement_type = 'in'::text) AND (grams_delta = (((- sacks) * 24000))::numeric)) OR ((movement_type = 'out'::text) AND (grams_delta = ((sacks * 24000))::numeric))))));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_grams_new_check" CHECK ((grams_new >= (0)::numeric));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_movement_type_check" CHECK ((movement_type = ANY (ARRAY['in'::text, 'out'::text])));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_new_balance_check" CHECK ((new_balance >= 0));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_previous_balance_check" CHECK ((previous_balance >= 0));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_reference_type_check" CHECK ((reference_type = ANY (ARRAY['amendoim_legacy_reclassify'::text, 'amendoim_physical_open'::text, 'amendoim_production_auto_open'::text, 'purchase_receipt'::text, 'order_stock_event'::text])));
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_sacks_check" CHECK ((sacks > 0));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_mass_conservation" CHECK ((((direction = 'reclassify'::text) AND (packs_after = (packs_before + packs)) AND (units_after = (units_before - ((100 * packs))::numeric))) OR ((direction = 'open'::text) AND (packs_after = (packs_before - packs)) AND (units_after = (units_before + ((100 * packs))::numeric))) OR ((direction = 'receipt'::text) AND (packs_after = (packs_before + packs)) AND (units_after = units_before)) OR ((direction = 'ship'::text) AND (packs_after = (packs_before - packs)) AND (units_after = units_before))));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_direction_check" CHECK ((direction = ANY (ARRAY['reclassify'::text, 'open'::text, 'receipt'::text, 'ship'::text])));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_packs_after_check" CHECK ((packs_after >= 0));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_packs_before_check" CHECK ((packs_before >= 0));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_packs_check" CHECK ((packs > 0));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_units_after_check" CHECK ((units_after >= (0)::numeric));
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_units_before_check" CHECK ((units_before >= (0)::numeric));
ALTER TABLE "public"."maltodextrina_sealed_events" ADD CONSTRAINT "maltodextrina_sealed_events_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."maltodextrina_sealed_events" ADD CONSTRAINT "maltodextrina_sealed_events_movement_type_check" CHECK ((movement_type = ANY (ARRAY['in'::text, 'out'::text])));
ALTER TABLE "public"."maltodextrina_sealed_events" ADD CONSTRAINT "maltodextrina_sealed_events_new_balance_check" CHECK ((new_balance >= 0));
ALTER TABLE "public"."maltodextrina_sealed_events" ADD CONSTRAINT "maltodextrina_sealed_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."maltodextrina_sealed_events" ADD CONSTRAINT "maltodextrina_sealed_events_sacks_check" CHECK ((sacks > 0));
ALTER TABLE "public"."p2_four_sealed_stock" ADD CONSTRAINT "p2_four_sealed_stock_pkey" PRIMARY KEY (product_id, storage_location_id, physical_state);
ALTER TABLE "public"."p2_four_sealed_stock" ADD CONSTRAINT "p2_four_sealed_stock_units_check" CHECK ((units >= 0));
ALTER TABLE "public"."p2_four_sealed_stock" ADD CONSTRAINT "p2_four_state_identity" CHECK ((((product_id = '0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b'::uuid) AND (physical_state = ANY (ARRAY['originalBoxes27'::text, 'intactUnits395'::text]))) OR ((product_id = ANY (ARRAY['6f43ad65-74d5-4db9-b931-1ecd6d124987'::uuid, 'ef118d1c-e7c7-45e3-b796-3a9908840f3c'::uuid])) AND (physical_state = 'originalPackages1kg'::text)) OR ((product_id = 'd913f0f2-4893-4985-9976-fcd9119a57b1'::uuid) AND (physical_state = 'originalBuckets98'::text))));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_balance_movement" CHECK ((((operation = ANY (ARRAY['receipt'::text, 'transfer_in'::text])) AND (new_balance = (previous_balance + units))) OR ((operation = ANY (ARRAY['open'::text, 'dispatch'::text])) AND (new_balance = (previous_balance - units)))));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_event_key_check" CHECK (((length(btrim(event_key)) >= 1) AND (length(btrim(event_key)) <= 250)));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_event_key_key" UNIQUE (event_key);
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_new_balance_check" CHECK ((new_balance >= 0));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_operation_check" CHECK ((operation = ANY (ARRAY['receipt'::text, 'open'::text, 'dispatch'::text, 'transfer_in'::text])));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_physical_evidence_reference_check" CHECK ((length(btrim(physical_evidence_reference)) > 0));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_previous_balance_check" CHECK ((previous_balance >= 0));
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_units_check" CHECK ((units > 0));
ALTER TABLE "public"."app_admin_capabilities" ADD CONSTRAINT "app_admin_capabilities_capability_check" CHECK ((capability = ANY (ARRAY['provision_users'::text, 'nucleo_manage'::text, 'shopee_manage_cycle_policy'::text, 'finance_g3_owner'::text])));
ALTER TABLE "public"."app_admin_capabilities" ADD CONSTRAINT "app_admin_capabilities_check" CHECK ((((active = true) AND (revoked_at IS NULL)) OR (active = false)));
ALTER TABLE "public"."app_admin_capabilities" ADD CONSTRAINT "app_admin_capabilities_pkey" PRIMARY KEY (id);
ALTER TABLE "fin_e3_card_private"."authorizations" ADD CONSTRAINT "authorizations_decision_ref_check" CHECK ((btrim(decision_ref) <> ''::text));
ALTER TABLE "fin_e3_card_private"."authorizations" ADD CONSTRAINT "authorizations_pkey" PRIMARY KEY (actor_id, account_id);
ALTER TABLE "fin_e3_card_private"."authorization_requests" ADD CONSTRAINT "authorization_requests_check" CHECK ((((approved_at IS NULL) AND (approved_until IS NULL) AND (decision_ref IS NULL)) OR ((approved_at IS NOT NULL) AND (approved_until = (approved_at + '01:00:00'::interval)) AND (NULLIF(btrim(decision_ref), ''::text) IS NOT NULL))));
ALTER TABLE "fin_e3_card_private"."authorization_requests" ADD CONSTRAINT "authorization_requests_pkey" PRIMARY KEY (id);
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "agent_review_owner_only" CHECK (((session_id IS NOT NULL) OR ((owner_capability_id IS NOT NULL) AND (authorization_request_id IS NULL))));
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "fin_g3_review_authority_kind" CHECK ((((owner_capability_id IS NULL) AND (authorization_request_id IS NOT NULL) AND (approved_until IS NOT NULL)) OR ((owner_capability_id IS NOT NULL) AND (authorization_request_id IS NULL) AND (approved_until IS NULL))));
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "reviewed_residuals_check" CHECK (((applied_at IS NULL) = (receipt IS NULL)));
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "reviewed_residuals_file_digest_check" CHECK ((file_digest ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "reviewed_residuals_pkey" PRIMARY KEY (id);
ALTER TABLE "finance_agent_private"."actions" ADD CONSTRAINT "actions_action_check" CHECK ((action = ANY (ARRAY['batch_update_categories'::text, 'create_transaction'::text, 'link_card_obligation'::text])));
ALTER TABLE "finance_agent_private"."actions" ADD CONSTRAINT "actions_actor_id_check" CHECK ((actor_id = '701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid));
ALTER TABLE "finance_agent_private"."actions" ADD CONSTRAINT "actions_actor_id_idempotency_key_key" UNIQUE (actor_id, idempotency_key);
ALTER TABLE "finance_agent_private"."actions" ADD CONSTRAINT "actions_affected_count_check" CHECK ((affected_count >= 0));
ALTER TABLE "finance_agent_private"."actions" ADD CONSTRAINT "actions_pkey" PRIMARY KEY (id);
ALTER TABLE "fin_settlement_private"."supplier_credits" ADD CONSTRAINT "supplier_credits_entry_id_key" UNIQUE (entry_id);
ALTER TABLE "fin_settlement_private"."supplier_credits" ADD CONSTRAINT "supplier_credits_evidence_check" CHECK ((btrim(evidence) <> ''::text));
ALTER TABLE "fin_settlement_private"."supplier_credits" ADD CONSTRAINT "supplier_credits_pkey" PRIMARY KEY (source_event_id);
ALTER TABLE "fin_settlement_private"."supplier_credits" ADD CONSTRAINT "supplier_credits_principal_check" CHECK ((principal > (0)::numeric));
ALTER TABLE "public"."production_salary_contact_links" ADD CONSTRAINT "production_salary_contact_links_contact_id_key" UNIQUE (contact_id);
ALTER TABLE "public"."production_salary_contact_links" ADD CONSTRAINT "production_salary_contact_links_pkey" PRIMARY KEY (employee_user_id);
ALTER TABLE "public"."financial_salary_terms" ADD CONSTRAINT "financial_salary_terms_amount" CHECK ((((mode = 'production'::text) AND (monthly_amount IS NULL)) OR ((mode = 'fixed'::text) AND (monthly_amount IS NOT NULL) AND (monthly_amount > (0)::numeric) AND (monthly_amount <= 999999999999.99) AND (monthly_amount = round(monthly_amount, 2)))));
ALTER TABLE "public"."financial_salary_terms" ADD CONSTRAINT "financial_salary_terms_effective_from_check" CHECK (((effective_from IS NULL) OR isfinite(effective_from)));
ALTER TABLE "public"."financial_salary_terms" ADD CONSTRAINT "financial_salary_terms_mode_check" CHECK ((mode = ANY (ARRAY['fixed'::text, 'production'::text])));
ALTER TABLE "public"."financial_salary_terms" ADD CONSTRAINT "financial_salary_terms_pkey" PRIMARY KEY (contact_id, revision);
ALTER TABLE "public"."financial_salary_terms" ADD CONSTRAINT "financial_salary_terms_revision_check" CHECK ((revision > 0));
ALTER TABLE "public"."production_salary_assessments" ADD CONSTRAINT "production_salary_assessments_competence_start_key" UNIQUE (competence_start);
ALTER TABLE "public"."production_salary_assessments" ADD CONSTRAINT "production_salary_assessments_complements_check" CHECK ((jsonb_typeof(complements) = 'array'::text));
ALTER TABLE "public"."production_salary_assessments" ADD CONSTRAINT "production_salary_assessments_pkey" PRIMARY KEY (closing_id);
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_amount_check" CHECK (((amount > (0)::numeric) AND (amount = round(amount, 2))));
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_check" CHECK ((target_entry_id <> source_entry_id));
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_check1" CHECK ((((reversed_at IS NULL) AND (reversed_by IS NULL) AND (reversal_reason IS NULL)) OR ((reversed_at IS NOT NULL) AND (reversed_by IS NOT NULL) AND (length(btrim(reversal_reason)) > 0))));
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_reason_check" CHECK ((length(btrim(reason)) > 0));
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_source_kind_check" CHECK ((source_kind = ANY (ARRAY['card'::text, 'bank'::text, 'cash'::text, 'mixed'::text])));
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_target_gross_check" CHECK ((target_gross > (0)::numeric));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_available_limit_check" CHECK (((abs(available_limit) <= 999999999999.99) AND (available_limit = round(available_limit, 2))));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_check" CHECK (((closing_date IS NULL) OR (due_date IS NULL) OR (closing_date <= due_date)));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_check1" CHECK (((total_limit IS NOT NULL) OR (available_limit IS NOT NULL) OR (observed_invoice_amount IS NOT NULL) OR (closing_date IS NOT NULL) OR (due_date IS NOT NULL)));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_closing_date_check" CHECK (((closing_date IS NULL) OR isfinite(closing_date)));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_due_date_check" CHECK (((due_date IS NULL) OR isfinite(due_date)));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_invoice_state_check" CHECK ((invoice_state = ANY (ARRAY['unknown'::text, 'open'::text, 'closed'::text])));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_observed_invoice_amount_check" CHECK (((observed_invoice_amount >= (0)::numeric) AND (observed_invoice_amount <= 999999999999.99) AND (observed_invoice_amount = round(observed_invoice_amount, 2))));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_observed_on_check" CHECK (isfinite(observed_on));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_source_check" CHECK (((length(btrim(source)) >= 1) AND (length(btrim(source)) <= 500)));
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_total_limit_check" CHECK (((total_limit >= (0)::numeric) AND (total_limit <= 999999999999.99) AND (total_limit = round(total_limit, 2))));
ALTER TABLE "public"."fin_bank_account_observations" ADD CONSTRAINT "fin_bank_account_observations_cutoff_kind_check" CHECK ((cutoff_kind = ANY (ARRAY['end_of_day'::text, 'intraday'::text])));
ALTER TABLE "public"."fin_bank_account_observations" ADD CONSTRAINT "fin_bank_account_observations_observed_balance_check" CHECK (((abs(observed_balance) <= 999999999999.99) AND (observed_balance = round(observed_balance, 2))));
ALTER TABLE "public"."fin_bank_account_observations" ADD CONSTRAINT "fin_bank_account_observations_observed_on_check" CHECK (isfinite(observed_on));
ALTER TABLE "public"."fin_bank_account_observations" ADD CONSTRAINT "fin_bank_account_observations_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."fin_bank_account_observations" ADD CONSTRAINT "fin_bank_account_observations_source_check" CHECK (((length(btrim(source)) >= 1) AND (length(btrim(source)) <= 500)));
ALTER TABLE "public"."fin_bank_statement_evidence_groups" ADD CONSTRAINT "fin_bank_statement_evidence_groups_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."fin_bank_statement_evidence_rows" ADD CONSTRAINT "fin_bank_statement_evidence_rows_hash_check" CHECK ((hash ~ '^[a-f0-9]{64}$'::text));
ALTER TABLE "public"."fin_bank_statement_evidence_rows" ADD CONSTRAINT "fin_bank_statement_evidence_rows_pkey" PRIMARY KEY (hash);
ALTER TABLE "public"."fin_bank_statement_evidence_movements" ADD CONSTRAINT "fin_bank_statement_evidence_movements_pkey" PRIMARY KEY (movement_id);
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_check" CHECK ((entry_id IS DISTINCT FROM source_entry_id));
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_check1" CHECK ((((source_entry_id IS NULL) AND (source_paid IS NULL)) OR ((source_entry_id IS NOT NULL) AND (source_paid >= principal) AND ((source_paid - principal) <= 0.02))));
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_pkey" PRIMARY KEY (id);
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_principal_check" CHECK ((principal > (0)::numeric));
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_reason_check" CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 2000)));
ALTER TABLE "auth"."identities" ADD CONSTRAINT "identities_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "auth"."sessions" ADD CONSTRAINT "sessions_oauth_client_id_fkey" FOREIGN KEY (oauth_client_id) REFERENCES auth.oauth_clients(id) ON DELETE CASCADE;
ALTER TABLE "auth"."sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_client_id_fkey" FOREIGN KEY (client_id) REFERENCES auth.oauth_clients(id) ON DELETE CASCADE;
ALTER TABLE "auth"."oauth_consents" ADD CONSTRAINT "oauth_consents_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "public"."nodes" ADD CONSTRAINT "nodes_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES nodes(id) ON DELETE CASCADE;
ALTER TABLE "public"."nodes" ADD CONSTRAINT "nodes_responsible_user_id_fkey" FOREIGN KEY (responsible_user_id) REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE "public"."products" ADD CONSTRAINT "products_family_id_fkey" FOREIGN KEY (family_id) REFERENCES product_categories(id) ON DELETE RESTRICT;
ALTER TABLE "public"."inventory" ADD CONSTRAINT "inventory_location_id_fkey" FOREIGN KEY (location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."inventory" ADD CONSTRAINT "inventory_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE "public"."inventory" ADD CONSTRAINT "inventory_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_channel_account_id_fkey" FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_financial_account_id_fkey" FOREIGN KEY (financial_account_id) REFERENCES financial_accounts(id) ON DELETE SET NULL;
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_commercial_presentation_id_fkey" FOREIGN KEY (commercial_presentation_id) REFERENCES commercial_presentations(id);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."contacts" ADD CONSTRAINT "contacts_campaign_idea_id_fkey" FOREIGN KEY (campaign_idea_id) REFERENCES digital_ideas(id) ON DELETE SET NULL;
ALTER TABLE "public"."inventory_movements" ADD CONSTRAINT "inventory_movements_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE "public"."inventory_movements" ADD CONSTRAINT "inventory_movements_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_closing_items" ADD CONSTRAINT "production_closing_items_closing_id_fkey" FOREIGN KEY (closing_id) REFERENCES production_closings(id) ON DELETE CASCADE;
ALTER TABLE "public"."production_closing_items" ADD CONSTRAINT "production_closing_items_employee_user_id_fkey" FOREIGN KEY (employee_user_id) REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE "public"."production_closing_items" ADD CONSTRAINT "production_closing_items_process_id_fkey" FOREIGN KEY (process_id) REFERENCES processes(id);
ALTER TABLE "public"."app_users" ADD CONSTRAINT "app_users_auth_user_id_fkey" FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id);
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_category_id_fkey" FOREIGN KEY (category_id) REFERENCES financial_categories(id);
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_channel_account_id_fkey" FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id);
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_external_freight_purchase_order_id_fkey" FOREIGN KEY (external_freight_purchase_order_id) REFERENCES purchase_orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id);
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_parent_entry_id_fkey" FOREIGN KEY (parent_entry_id) REFERENCES financial_entries(id) ON DELETE SET NULL;
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_platform_id_fkey" FOREIGN KEY (platform_id) REFERENCES digital_platforms(id) ON DELETE RESTRICT;
ALTER TABLE "public"."financial_entries" ADD CONSTRAINT "financial_entries_purchase_order_id_fkey" FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."financial_movements" ADD CONSTRAINT "financial_movements_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id);
ALTER TABLE "public"."financial_movements" ADD CONSTRAINT "financial_movements_entry_id_fkey" FOREIGN KEY (entry_id) REFERENCES financial_entries(id) ON DELETE CASCADE;
ALTER TABLE "public"."digital_ideas" ADD CONSTRAINT "digital_ideas_node_id_fkey" FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE SET NULL;
ALTER TABLE "public"."digital_ideas" ADD CONSTRAINT "digital_ideas_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL;
ALTER TABLE "public"."digital_ideas" ADD CONSTRAINT "digital_ideas_seasonal_day_id_fkey" FOREIGN KEY (seasonal_day_id) REFERENCES seasonal_days(id) ON DELETE SET NULL;
ALTER TABLE "public"."digital_platforms" ADD CONSTRAINT "digital_platforms_group_id_fkey" FOREIGN KEY (group_id) REFERENCES digital_platform_groups(id) ON DELETE SET NULL;
ALTER TABLE "public"."digital_platforms" ADD CONSTRAINT "digital_platforms_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES digital_platforms(id) ON DELETE SET NULL;
ALTER TABLE "public"."service_conversations" ADD CONSTRAINT "service_conversations_assigned_to_fkey" FOREIGN KEY (assigned_to) REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE "public"."service_conversations" ADD CONSTRAINT "service_conversations_platform_id_fkey" FOREIGN KEY (platform_id) REFERENCES digital_platforms(id) ON DELETE SET NULL;
ALTER TABLE "public"."contact_history" ADD CONSTRAINT "contact_history_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE;
ALTER TABLE "public"."contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE;
ALTER TABLE "public"."contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_tag_id_fkey" FOREIGN KEY (tag_id) REFERENCES contact_tags(id) ON DELETE CASCADE;
ALTER TABLE "public"."contact_activities" ADD CONSTRAINT "contact_activities_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE;
ALTER TABLE "public"."delivery_stops" ADD CONSTRAINT "delivery_stops_route_id_fkey" FOREIGN KEY (route_id) REFERENCES delivery_routes(id) ON DELETE CASCADE;
ALTER TABLE "public"."invoices" ADD CONSTRAINT "invoices_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
ALTER TABLE "public"."invoices" ADD CONSTRAINT "invoices_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;
ALTER TABLE "public"."marketplace_settlements" ADD CONSTRAINT "marketplace_settlements_channel_account_id_fkey" FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."marketplace_settlements" ADD CONSTRAINT "marketplace_settlements_financial_account_id_fkey" FOREIGN KEY (financial_account_id) REFERENCES financial_accounts(id) ON DELETE SET NULL;
ALTER TABLE "public"."marketplace_settlements" ADD CONSTRAINT "marketplace_settlements_platform_id_fkey" FOREIGN KEY (platform_id) REFERENCES digital_platforms(id) ON DELETE RESTRICT;
ALTER TABLE "public"."marketplace_settlement_orders" ADD CONSTRAINT "marketplace_settlement_orders_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."marketplace_settlement_orders" ADD CONSTRAINT "marketplace_settlement_orders_settlement_id_fkey" FOREIGN KEY (settlement_id) REFERENCES marketplace_settlements(id) ON DELETE CASCADE;
ALTER TABLE "public"."financial_order_links" ADD CONSTRAINT "financial_order_links_financial_entry_id_fkey" FOREIGN KEY (financial_entry_id) REFERENCES financial_entries(id) ON DELETE CASCADE;
ALTER TABLE "public"."financial_order_links" ADD CONSTRAINT "financial_order_links_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_product_mappings_channel_account_id_fkey" FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_product_mappings_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE "public"."marketplace_product_mappings" ADD CONSTRAINT "marketplace_product_mappings_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."product_variants" ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE "public"."channel_accounts" ADD CONSTRAINT "channel_accounts_platform_id_fkey" FOREIGN KEY (platform_id) REFERENCES digital_platforms(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_contact_id_fkey" FOREIGN KEY (supplier_contact_id) REFERENCES contacts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_presentations" ADD CONSTRAINT "purchase_presentations_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_order_id_fkey" FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE CASCADE;
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_presentation_id_fkey" FOREIGN KEY (purchase_presentation_id) REFERENCES purchase_presentations(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_receipts" ADD CONSTRAINT "purchase_receipts_purchase_order_id_fkey" FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_receipts" ADD CONSTRAINT "purchase_receipts_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_purchase_order_item_id_fkey" FOREIGN KEY (purchase_order_item_id) REFERENCES purchase_order_items(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_purchase_receipt_id_fkey" FOREIGN KEY (purchase_receipt_id) REFERENCES purchase_receipts(id) ON DELETE CASCADE;
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentations_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE "public"."commercial_presentations" ADD CONSTRAINT "commercial_presentations_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_closing_sources" ADD CONSTRAINT "production_closing_sources_closing_id_fkey" FOREIGN KEY (closing_id) REFERENCES production_closings(id) ON DELETE CASCADE;
ALTER TABLE "public"."production_closing_sources" ADD CONSTRAINT "production_closing_sources_employee_user_id_fkey" FOREIGN KEY (employee_user_id) REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE "public"."production_closing_sources" ADD CONSTRAINT "production_closing_sources_process_id_fkey" FOREIGN KEY (process_id) REFERENCES processes(id) ON DELETE SET NULL;
ALTER TABLE "public"."production_closing_financial_entries" ADD CONSTRAINT "production_closing_financial_entries_closing_id_fkey" FOREIGN KEY (closing_id) REFERENCES production_closings(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_closing_financial_entries" ADD CONSTRAINT "production_closing_financial_entries_financial_entry_id_fkey" FOREIGN KEY (financial_entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL;
ALTER TABLE "public"."operational_incidents" ADD CONSTRAINT "operational_incidents_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL;
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_channel_account_id_fkey" FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_marketplace_product_mapping_id_fkey" FOREIGN KEY (marketplace_product_mapping_id) REFERENCES marketplace_product_mappings(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_rule_versions" ADD CONSTRAINT "economic_rule_versions_supersedes_rule_version_id_fkey" FOREIGN KEY (supersedes_rule_version_id) REFERENCES economic_rule_versions(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_channel_account_id_fkey" FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_commercial_presentation_id_fkey" FOREIGN KEY (commercial_presentation_id) REFERENCES commercial_presentations(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_marketplace_product_mapping__fkey" FOREIGN KEY (marketplace_product_mapping_id) REFERENCES marketplace_product_mappings(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_rule_version_id_fkey" FOREIGN KEY (rule_version_id) REFERENCES economic_rule_versions(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_snapshots" ADD CONSTRAINT "economic_prediction_snapshots_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconciliati_marketplace_settlement_id_fkey" FOREIGN KEY (marketplace_settlement_id) REFERENCES marketplace_settlements(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconciliations_financial_entry_id_fkey" FOREIGN KEY (financial_entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconciliations_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_prediction_reconciliations" ADD CONSTRAINT "economic_prediction_reconciliations_prediction_snapshot_id_fkey" FOREIGN KEY (prediction_snapshot_id) REFERENCES economic_prediction_snapshots(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_financial_entry_id_fkey" FOREIGN KEY (financial_entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_incident_id_fkey" FOREIGN KEY (incident_id) REFERENCES operational_incidents(id) ON DELETE RESTRICT;
ALTER TABLE "public"."economic_financial_attributions" ADD CONSTRAINT "economic_financial_attributions_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."purchase_final_closures" ADD CONSTRAINT "purchase_final_closures_purchase_order_id_fkey" FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id);
ALTER TABLE "public"."purchase_final_closure_items" ADD CONSTRAINT "purchase_final_closure_items_purchase_order_id_fkey" FOREIGN KEY (purchase_order_id) REFERENCES purchase_final_closures(purchase_order_id);
ALTER TABLE "public"."purchase_final_closure_items" ADD CONSTRAINT "purchase_final_closure_items_purchase_order_item_id_fkey" FOREIGN KEY (purchase_order_item_id) REFERENCES purchase_order_items(id);
ALTER TABLE "public"."glucodry_sealed_events" ADD CONSTRAINT "glucodry_sealed_events_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."chocolate_sealed_events" ADD CONSTRAINT "chocolate_sealed_events_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE "public"."amendoim_sealed_events" ADD CONSTRAINT "amendoim_sealed_events_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."trufa_pack_sealed_events" ADD CONSTRAINT "trufa_pack_sealed_events_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE "public"."maltodextrina_sealed_events" ADD CONSTRAINT "maltodextrina_sealed_events_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."p2_four_sealed_stock" ADD CONSTRAINT "p2_four_sealed_stock_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id);
ALTER TABLE "public"."p2_four_sealed_stock" ADD CONSTRAINT "p2_four_sealed_stock_storage_location_id_fkey" FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id);
ALTER TABLE "public"."p2_four_sealed_events" ADD CONSTRAINT "p2_four_sealed_events_product_id_storage_location_id_physi_fkey" FOREIGN KEY (product_id, storage_location_id, physical_state) REFERENCES p2_four_sealed_stock(product_id, storage_location_id, physical_state);
ALTER TABLE "public"."app_admin_capabilities" ADD CONSTRAINT "app_admin_capabilities_auth_user_id_fkey" FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "public"."app_admin_capabilities" ADD CONSTRAINT "app_admin_capabilities_granted_by_auth_user_id_fkey" FOREIGN KEY (granted_by_auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE "fin_e3_card_private"."authorizations" ADD CONSTRAINT "authorizations_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id);
ALTER TABLE "fin_e3_card_private"."authorizations" ADD CONSTRAINT "authorizations_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id);
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "reviewed_residuals_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id);
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ADD CONSTRAINT "reviewed_residuals_authorization_request_id_fkey" FOREIGN KEY (authorization_request_id) REFERENCES fin_e3_card_private.authorization_requests(id);
ALTER TABLE "fin_settlement_private"."supplier_credits" ADD CONSTRAINT "supplier_credits_entry_id_fkey" FOREIGN KEY (entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "fin_settlement_private"."supplier_credits" ADD CONSTRAINT "supplier_credits_source_event_id_fkey" FOREIGN KEY (source_event_id) REFERENCES p2_four_sealed_events(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_salary_contact_links" ADD CONSTRAINT "production_salary_contact_links_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_salary_contact_links" ADD CONSTRAINT "production_salary_contact_links_employee_user_id_fkey" FOREIGN KEY (employee_user_id) REFERENCES app_users(id) ON DELETE RESTRICT;
ALTER TABLE "public"."financial_salary_terms" ADD CONSTRAINT "financial_salary_terms_contact_id_fkey" FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_salary_assessments" ADD CONSTRAINT "production_salary_assessments_closing_id_fkey" FOREIGN KEY (closing_id) REFERENCES production_closings(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_source_entry_id_fkey" FOREIGN KEY (source_entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "public"."production_salary_card_allocations" ADD CONSTRAINT "production_salary_card_allocations_target_entry_id_fkey" FOREIGN KEY (target_entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "public"."fin_credit_card_observations" ADD CONSTRAINT "fin_credit_card_observations_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."fin_bank_account_observations" ADD CONSTRAINT "fin_bank_account_observations_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT;
ALTER TABLE "public"."fin_bank_statement_evidence_groups" ADD CONSTRAINT "fin_bank_statement_evidence_groups_account_id_fkey" FOREIGN KEY (account_id) REFERENCES financial_accounts(id);
ALTER TABLE "public"."fin_bank_statement_evidence_rows" ADD CONSTRAINT "fin_bank_statement_evidence_rows_group_id_fkey" FOREIGN KEY (group_id) REFERENCES fin_bank_statement_evidence_groups(id);
ALTER TABLE "public"."fin_bank_statement_evidence_movements" ADD CONSTRAINT "fin_bank_statement_evidence_movements_group_id_fkey" FOREIGN KEY (group_id) REFERENCES fin_bank_statement_evidence_groups(id);
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_entry_id_fkey" FOREIGN KEY (entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ADD CONSTRAINT "historical_purchase_settlements_source_entry_id_fkey" FOREIGN KEY (source_entry_id) REFERENCES financial_entries(id) ON DELETE RESTRICT;
CREATE INDEX users_instance_id_idx ON auth.users USING btree (instance_id);
CREATE INDEX users_instance_id_email_idx ON auth.users USING btree (instance_id, lower((email)::text));
CREATE UNIQUE INDEX confirmation_token_idx ON auth.users USING btree (confirmation_token) WHERE ((confirmation_token)::text !~ '^[0-9 ]*$'::text);
CREATE UNIQUE INDEX recovery_token_idx ON auth.users USING btree (recovery_token) WHERE ((recovery_token)::text !~ '^[0-9 ]*$'::text);
CREATE UNIQUE INDEX email_change_token_current_idx ON auth.users USING btree (email_change_token_current) WHERE ((email_change_token_current)::text !~ '^[0-9 ]*$'::text);
CREATE UNIQUE INDEX email_change_token_new_idx ON auth.users USING btree (email_change_token_new) WHERE ((email_change_token_new)::text !~ '^[0-9 ]*$'::text);
CREATE UNIQUE INDEX reauthentication_token_idx ON auth.users USING btree (reauthentication_token) WHERE ((reauthentication_token)::text !~ '^[0-9 ]*$'::text);
CREATE UNIQUE INDEX users_email_partial_key ON auth.users USING btree (email) WHERE (is_sso_user = false);
CREATE INDEX users_is_anonymous_idx ON auth.users USING btree (is_anonymous);
CREATE INDEX identities_user_id_idx ON auth.identities USING btree (user_id);
CREATE INDEX identities_email_idx ON auth.identities USING btree (email text_pattern_ops);
CREATE INDEX user_id_created_at_idx ON auth.sessions USING btree (user_id, created_at);
CREATE INDEX sessions_user_id_idx ON auth.sessions USING btree (user_id);
CREATE INDEX sessions_not_after_idx ON auth.sessions USING btree (not_after DESC);
CREATE INDEX sessions_oauth_client_id_idx ON auth.sessions USING btree (oauth_client_id);
CREATE INDEX oauth_clients_deleted_at_idx ON auth.oauth_clients USING btree (deleted_at);
CREATE INDEX oauth_consents_active_user_client_idx ON auth.oauth_consents USING btree (user_id, client_id) WHERE (revoked_at IS NULL);
CREATE INDEX oauth_consents_user_order_idx ON auth.oauth_consents USING btree (user_id, granted_at DESC);
CREATE INDEX oauth_consents_active_client_idx ON auth.oauth_consents USING btree (client_id) WHERE (revoked_at IS NULL);
CREATE INDEX idx_nodes_parent_order ON public.nodes USING btree (parent_id, order_index);
CREATE INDEX nodes_parent_id_idx ON public.nodes USING btree (parent_id);
CREATE INDEX nodes_responsible_user_id_idx ON public.nodes USING btree (responsible_user_id);
CREATE INDEX nodes_is_active_idx ON public.nodes USING btree (is_active);
CREATE INDEX nodes_node_type_idx ON public.nodes USING btree (node_type);
CREATE UNIQUE INDEX nodes_single_active_root_uniq ON public.nodes USING btree ((1)) WHERE ((node_type = 'root'::text) AND (is_active = true));
CREATE UNIQUE INDEX nodes_active_sibling_title_uniq ON public.nodes USING btree (COALESCE((parent_id)::text, ''::text), lower(regexp_replace(btrim(title), '\s+'::text, ' '::text, 'g'::text))) WHERE (is_active = true);
CREATE INDEX idx_products_deleted_at ON public.products USING btree (deleted_at) WHERE (deleted_at IS NULL);
CREATE INDEX idx_products_category ON public.products USING btree (category);
CREATE INDEX idx_products_family_id ON public.products USING btree (family_id) WHERE (family_id IS NOT NULL);
CREATE INDEX inventory_variant_id_idx ON public.inventory USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE INDEX idx_orders_status ON public.orders USING btree (status);
CREATE INDEX idx_orders_date ON public.orders USING btree (order_date);
CREATE INDEX idx_orders_deleted_at ON public.orders USING btree (deleted_at) WHERE (deleted_at IS NULL);
CREATE INDEX idx_orders_contact_id ON public.orders USING btree (contact_id);
CREATE INDEX idx_orders_production_date ON public.orders USING btree (production_date);
CREATE INDEX idx_orders_delivery_date ON public.orders USING btree (delivery_date);
CREATE INDEX idx_orders_contact_status ON public.orders USING btree (contact_id, status);
CREATE INDEX orders_channel_account_id_idx ON public.orders USING btree (channel_account_id);
CREATE UNIQUE INDEX orders_sale_request_key_unique_idx ON public.orders USING btree (sale_request_key) WHERE (sale_request_key IS NOT NULL);
CREATE UNIQUE INDEX orders_internal_order_number_key ON public.orders USING btree (internal_order_number);
CREATE INDEX orders_operational_status_idx ON public.orders USING btree (operational_status);
CREATE UNIQUE INDEX orders_shopee_account_external_unique ON public.orders USING btree (channel_account_id, order_number) WHERE ((channel = 'shopee'::text) AND (channel_account_id IS NOT NULL) AND (order_number IS NOT NULL) AND (deleted_at IS NULL));
CREATE INDEX order_items_variant_id_idx ON public.order_items USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE INDEX order_items_commercial_group_id_idx ON public.order_items USING btree (commercial_group_id) WHERE (commercial_group_id IS NOT NULL);
CREATE INDEX idx_contacts_type ON public.contacts USING btree (type);
CREATE INDEX idx_contacts_name ON public.contacts USING btree (name);
CREATE INDEX idx_contacts_funnel_status ON public.contacts USING btree (funnel_status);
CREATE INDEX idx_contacts_phone_digits ON public.contacts USING btree (regexp_replace(COALESCE(phone, ''::text), '\D'::text, ''::text, 'g'::text));
CREATE INDEX idx_contacts_whatsapp_digits ON public.contacts USING btree (regexp_replace(COALESCE(whatsapp, ''::text), '\D'::text, ''::text, 'g'::text));
CREATE INDEX idx_contacts_mobile_digits ON public.contacts USING btree (regexp_replace(COALESCE(mobile, ''::text), '\D'::text, ''::text, 'g'::text));
CREATE INDEX idx_contacts_email_lower ON public.contacts USING btree (lower(email));
CREATE INDEX idx_contacts_phone_normalized ON public.contacts USING btree (phone_normalized) WHERE (phone_normalized IS NOT NULL);
CREATE INDEX idx_contacts_crm_stage ON public.contacts USING btree (funnel_status) WHERE (is_active = true);
CREATE INDEX idx_contacts_crm_next_action ON public.contacts USING btree (next_action_date) WHERE (is_active = true);
CREATE INDEX idx_inventory_movements_product ON public.inventory_movements USING btree (product_id);
CREATE INDEX idx_inventory_movements_created ON public.inventory_movements USING btree (created_at DESC);
CREATE INDEX idx_inventory_movements_type ON public.inventory_movements USING btree (movement_type);
CREATE UNIQUE INDEX uq_inventory_movements_event_key ON public.inventory_movements USING btree (event_key) WHERE (event_key IS NOT NULL);
CREATE INDEX inventory_movements_variant_id_idx ON public.inventory_movements USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE UNIQUE INDEX app_users_auth_user_id_unique ON public.app_users USING btree (auth_user_id) WHERE (auth_user_id IS NOT NULL);
CREATE INDEX idx_financial_entries_type ON public.financial_entries USING btree (type);
CREATE INDEX idx_financial_entries_due_date ON public.financial_entries USING btree (due_date);
CREATE INDEX idx_financial_entries_status ON public.financial_entries USING btree (value, value_paid);
CREATE INDEX idx_financial_entries_order ON public.financial_entries USING btree (order_id);
CREATE UNIQUE INDEX uniq_financial_entries_import_hash ON public.financial_entries USING btree (import_hash) WHERE (import_hash IS NOT NULL);
CREATE INDEX idx_financial_entries_account_due ON public.financial_entries USING btree (account_id, due_date);
CREATE INDEX idx_financial_entries_recurrence_series ON public.financial_entries USING btree (recurrence_series_id);
CREATE UNIQUE INDEX uq_financial_entries_recurrence_seq ON public.financial_entries USING btree (recurrence_series_id, recurrence_sequence) WHERE ((recurrence_series_id IS NOT NULL) AND (recurrence_sequence IS NOT NULL));
CREATE UNIQUE INDEX uq_financial_entries_import_external_id ON public.financial_entries USING btree (account_id, import_source, import_external_id) WHERE (import_external_id IS NOT NULL);
CREATE UNIQUE INDEX uq_financial_receivable_per_order ON public.financial_entries USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (type = 'receber'::text) AND (parent_entry_id IS NULL));
CREATE INDEX financial_entries_platform_id_idx ON public.financial_entries USING btree (platform_id);
CREATE INDEX financial_entries_channel_account_id_idx ON public.financial_entries USING btree (channel_account_id);
CREATE INDEX idx_financial_entries_purchase_order ON public.financial_entries USING btree (purchase_order_id) WHERE (purchase_order_id IS NOT NULL);
CREATE UNIQUE INDEX uq_financial_entries_purchase_installment ON public.financial_entries USING btree (purchase_order_id, purchase_installment_number) WHERE (purchase_order_id IS NOT NULL);
CREATE INDEX financial_entries_external_freight_purchase_idx ON public.financial_entries USING btree (external_freight_purchase_order_id) WHERE (external_freight_purchase_order_id IS NOT NULL);
CREATE INDEX idx_financial_movements_entry ON public.financial_movements USING btree (entry_id);
CREATE UNIQUE INDEX uq_financial_movements_import_hash ON public.financial_movements USING btree (import_hash) WHERE (import_hash IS NOT NULL);
CREATE INDEX idx_digital_ideas_product_id ON public.digital_ideas USING btree (product_id);
CREATE INDEX idx_digital_ideas_serial_number ON public.digital_ideas USING btree (serial_number);
CREATE INDEX idx_digital_ideas_seasonal_day_id ON public.digital_ideas USING btree (seasonal_day_id);
CREATE INDEX idx_digital_ideas_seasonal_date ON public.digital_ideas USING btree (seasonal_date);
CREATE INDEX idx_digital_ideas_status_order ON public.digital_ideas USING btree (status, order_index);
CREATE INDEX idx_service_conversations_platform ON public.service_conversations USING btree (platform_id);
CREATE INDEX idx_service_conversations_status ON public.service_conversations USING btree (status);
CREATE INDEX idx_service_conversations_contact ON public.service_conversations USING btree (contact_id);
CREATE INDEX idx_service_conversations_inbox ON public.service_conversations USING btree (needs_reply, attendance_state, last_message_at DESC);
CREATE INDEX idx_service_conversations_assigned_to ON public.service_conversations USING btree (assigned_to, last_message_at DESC);
CREATE INDEX idx_contact_history_contact ON public.contact_history USING btree (contact_id, created_at DESC);
CREATE INDEX idx_contact_history_contact_date ON public.contact_history USING btree (contact_id, interaction_date DESC);
CREATE INDEX idx_contact_history_event_code ON public.contact_history USING btree (event_code, interaction_date DESC);
CREATE INDEX idx_contact_activities_contact ON public.contact_activities USING btree (contact_id);
CREATE INDEX idx_delivery_routes_scheduled_date ON public.delivery_routes USING btree (scheduled_date);
CREATE INDEX idx_delivery_stops_route_id ON public.delivery_stops USING btree (route_id);
CREATE INDEX idx_delivery_stops_contact_id ON public.delivery_stops USING btree (contact_id);
CREATE INDEX idx_delivery_stops_order_id ON public.delivery_stops USING btree (order_id);
CREATE INDEX idx_invoices_order ON public.invoices USING btree (order_id);
CREATE INDEX idx_invoices_contact ON public.invoices USING btree (contact_id);
CREATE INDEX idx_invoices_status ON public.invoices USING btree (status);
CREATE INDEX marketplace_settlements_platform_id_idx ON public.marketplace_settlements USING btree (platform_id);
CREATE INDEX marketplace_settlements_channel_account_id_idx ON public.marketplace_settlements USING btree (channel_account_id);
CREATE INDEX idx_financial_order_links_entry ON public.financial_order_links USING btree (financial_entry_id);
CREATE INDEX marketplace_product_mappings_channel_account_id_idx ON public.marketplace_product_mappings USING btree (channel_account_id);
CREATE UNIQUE INDEX marketplace_product_mappings_canonical_account_item_unique_idx ON public.marketplace_product_mappings USING btree (marketplace, channel_account_id, external_item_key) WHERE (channel_account_id IS NOT NULL);
CREATE INDEX marketplace_product_mappings_variant_id_idx ON public.marketplace_product_mappings USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE UNIQUE INDEX marketplace_mapping_official_identity_unique ON public.marketplace_product_mappings USING btree (channel_account_id, external_item_id, external_model_id) WHERE ((marketplace = 'shopee'::text) AND (external_item_id IS NOT NULL) AND (external_model_id IS NOT NULL));
CREATE INDEX product_variants_product_id_idx ON public.product_variants USING btree (product_id);
CREATE UNIQUE INDEX channel_accounts_platform_name_unique_idx ON public.channel_accounts USING btree (platform_id, lower(btrim(name)));
CREATE INDEX channel_accounts_platform_id_idx ON public.channel_accounts USING btree (platform_id);
CREATE INDEX purchase_orders_supplier_contact_id_idx ON public.purchase_orders USING btree (supplier_contact_id);
CREATE INDEX purchase_orders_status_idx ON public.purchase_orders USING btree (status);
CREATE UNIQUE INDEX purchase_orders_internal_purchase_number_key ON public.purchase_orders USING btree (internal_purchase_number);
CREATE INDEX purchase_presentations_identity_idx ON public.purchase_presentations USING btree (product_id, variant_id);
CREATE INDEX purchase_order_items_purchase_order_id_idx ON public.purchase_order_items USING btree (purchase_order_id);
CREATE INDEX purchase_receipts_purchase_order_id_idx ON public.purchase_receipts USING btree (purchase_order_id);
CREATE INDEX purchase_receipts_status_idx ON public.purchase_receipts USING btree (status);
CREATE INDEX purchase_receipt_items_receipt_id_idx ON public.purchase_receipt_items USING btree (purchase_receipt_id);
CREATE INDEX purchase_receipt_items_order_item_id_idx ON public.purchase_receipt_items USING btree (purchase_order_item_id);
CREATE UNIQUE INDEX commercial_presentations_identity_name_unique ON public.commercial_presentations USING btree (product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
CREATE INDEX commercial_presentations_identity_idx ON public.commercial_presentations USING btree (product_id, variant_id, is_active);
CREATE INDEX idx_production_closing_sources_closing ON public.production_closing_sources USING btree (closing_id);
CREATE INDEX idx_production_closing_sources_date ON public.production_closing_sources USING btree (source_date);
CREATE UNIQUE INDEX uq_production_closing_financial_employee ON public.production_closing_financial_entries USING btree (closing_id, lower(btrim(employee_name)));
CREATE INDEX idx_production_closing_financial_closing ON public.production_closing_financial_entries USING btree (closing_id);
CREATE INDEX idx_operational_incidents_open ON public.operational_incidents USING btree (status, area, created_at);
CREATE INDEX idx_operational_incidents_source ON public.operational_incidents USING btree (source_type, source_id);
CREATE INDEX idx_operational_incidents_identity ON public.operational_incidents USING btree (product_id, variant_id, status);
CREATE INDEX economic_rule_versions_lookup_idx ON public.economic_rule_versions USING btree (marketplace, channel_account_id, marketplace_product_mapping_id, effective_from, effective_to);
CREATE INDEX economic_rule_versions_active_idx ON public.economic_rule_versions USING btree (engine_key, status, effective_from, effective_to);
CREATE INDEX economic_prediction_snapshots_context_idx ON public.economic_prediction_snapshots USING btree (marketplace, channel_account_id, marketplace_product_mapping_id, effective_at, created_at);
CREATE INDEX economic_prediction_snapshots_rule_idx ON public.economic_prediction_snapshots USING btree (rule_version_id) WHERE (rule_version_id IS NOT NULL);
CREATE INDEX economic_prediction_reconciliations_snapshot_idx ON public.economic_prediction_reconciliations USING btree (prediction_snapshot_id, reconciliation_version DESC, created_at DESC);
CREATE INDEX economic_prediction_reconciliations_order_idx ON public.economic_prediction_reconciliations USING btree (order_id) WHERE (order_id IS NOT NULL);
CREATE INDEX economic_financial_attributions_entry_idx ON public.economic_financial_attributions USING btree (financial_entry_id);
CREATE INDEX economic_financial_attributions_order_idx ON public.economic_financial_attributions USING btree (order_id, block);
CREATE INDEX economic_financial_attributions_incident_idx ON public.economic_financial_attributions USING btree (incident_id, block);
CREATE UNIQUE INDEX economic_financial_attributions_unique_scope ON public.economic_financial_attributions USING btree (financial_entry_id, block, COALESCE(order_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(incident_id, '00000000-0000-0000-0000-000000000000'::uuid), subcategory, effect);
CREATE INDEX idx_glucodry_sealed_events_reference ON public.glucodry_sealed_events USING btree (reference_type, reference_id);
CREATE INDEX idx_cb3_events_reference ON public.chocolate_sealed_events USING btree (reference_type, reference_id);
CREATE INDEX idx_am2_events_reference ON public.amendoim_sealed_events USING btree (reference_type, reference_id);
CREATE INDEX idx_trufa_pack_events_location ON public.trufa_pack_sealed_events USING btree (storage_location_id, variant_id, created_at DESC);
CREATE INDEX p2_four_events_lookup ON public.p2_four_sealed_events USING btree (product_id, storage_location_id, created_at DESC);
CREATE UNIQUE INDEX app_admin_capabilities_active_uidx ON public.app_admin_capabilities USING btree (auth_user_id, capability) WHERE (active = true);
CREATE INDEX app_admin_capabilities_auth_user_idx ON public.app_admin_capabilities USING btree (auth_user_id, capability, active);
CREATE UNIQUE INDEX app_admin_capabilities_single_fin_g3_owner ON public.app_admin_capabilities USING btree (capability) WHERE ((capability = 'finance_g3_owner'::text) AND active AND (revoked_at IS NULL));
CREATE INDEX fin_e3_card_requests_lookup ON fin_e3_card_private.authorization_requests USING btree (actor_id, account_id, session_id, requested_at DESC);
CREATE INDEX production_salary_card_allocations_target_entry_id_idx ON public.production_salary_card_allocations USING btree (target_entry_id) WHERE (reversed_at IS NULL);
CREATE INDEX production_salary_card_allocations_source_entry_id_idx ON public.production_salary_card_allocations USING btree (source_entry_id) WHERE (reversed_at IS NULL);
CREATE INDEX fin_credit_card_observations_latest ON public.fin_credit_card_observations USING btree (account_id, observed_on DESC, recorded_at DESC, id DESC);
CREATE INDEX fin_bank_account_observations_latest ON public.fin_bank_account_observations USING btree (account_id, observed_on DESC, recorded_at DESC, id DESC);
CREATE UNIQUE INDEX historical_purchase_active_target ON fin_settlement_private.historical_purchase_settlements USING btree (entry_id) WHERE (reversed_at IS NULL);
CREATE UNIQUE INDEX historical_purchase_active_source ON fin_settlement_private.historical_purchase_settlements USING btree (source_entry_id) WHERE ((reversed_at IS NULL) AND (source_entry_id IS NOT NULL));
ALTER TABLE "auth"."identities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth"."sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth"."users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_e3_card_private"."authorization_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_e3_card_private"."authorizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_e3_card_private"."reviewed_residuals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_settlement_private"."historical_purchase_settlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_settlement_private"."supplier_credits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finance_agent_private"."actions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."amendoim_sealed_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."app_admin_capabilities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."app_users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."channel_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."chocolate_sealed_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."commercial_presentations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."contact_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."contact_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."contact_tag_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."contact_tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."delivery_routes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."delivery_stops" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."digital_ideas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."digital_platform_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."digital_platforms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."economic_financial_attributions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."economic_prediction_reconciliations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."economic_prediction_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."economic_rule_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."fin_bank_account_observations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."fin_bank_statement_evidence_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."fin_bank_statement_evidence_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."fin_bank_statement_evidence_rows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."fin_credit_card_observations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."financial_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."financial_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."financial_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."financial_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."financial_order_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."financial_salary_terms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."glucodry_sealed_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."inventory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."inventory_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."maltodextrina_sealed_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."marketplace_product_mappings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."marketplace_settlement_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."marketplace_settlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."nodes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."operational_incidents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."p2_four_sealed_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."p2_four_sealed_stock" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."processes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."product_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."product_variants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_closing_financial_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_closing_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_closing_sources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_closings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_salary_assessments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_salary_card_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."production_salary_contact_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_final_closure_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_final_closures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_presentations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_receipt_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchase_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."seasonal_days" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."service_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."storage_locations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."trufa_pack_sealed_events" ENABLE ROW LEVEL SECURITY;
