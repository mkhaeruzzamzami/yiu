-- Migration: 0002_p0e_workforce_payroll_schedules.sql
-- Description: Creates persistent PostgreSQL tables for Salary Policies, Payroll Runs, Shift Schedules, and Shift Notifications
-- Target: Staging / Neon PostgreSQL
-- Safety: Non-destructive, uses CREATE TABLE IF NOT EXISTS and CREATE INDEX IF NOT EXISTS

-- 1. Salary Policies (Compensation configuration per employee)
CREATE TABLE IF NOT EXISTS "salary_policies" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "employee_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "base_salary" numeric(12, 2) DEFAULT '0' NOT NULL,
  "type" text DEFAULT 'MONTHLY' NOT NULL,
  "daily_meal_allowance" numeric(12, 2) DEFAULT '0' NOT NULL,
  "transport_allowance" numeric(12, 2) DEFAULT '0' NOT NULL,
  "overtime_hourly_rate" numeric(12, 2) DEFAULT '0' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_salary_policies_tenant_employee" ON "salary_policies" ("tenant_id", "employee_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_salary_policies_tenant" ON "salary_policies" ("tenant_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_salary_policies_employee" ON "salary_policies" ("employee_id");
--> statement-breakpoint

-- 2. Payroll Runs (Payroll run history, calculations, and disbursements)
CREATE TABLE IF NOT EXISTS "payroll_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "employee_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "period_start" text NOT NULL,
  "period_end" text NOT NULL,
  "employee_name" text NOT NULL,
  "base_salary" numeric(12, 2) DEFAULT '0' NOT NULL,
  "total_shifts_worked" integer DEFAULT 0 NOT NULL,
  "overtime_pay" numeric(12, 2) DEFAULT '0' NOT NULL,
  "allowances" numeric(12, 2) DEFAULT '0' NOT NULL,
  "legal_deductions" numeric(12, 2) DEFAULT '0' NOT NULL,
  "net_salary" numeric(12, 2) DEFAULT '0' NOT NULL,
  "is_approved_by_owner" boolean DEFAULT false NOT NULL,
  "approved_at" timestamp,
  "payment_status" text DEFAULT 'DRAFT' NOT NULL,
  "generated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_payroll_runs_tenant_period" ON "payroll_runs" ("tenant_id", "period_start", "period_end");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_payroll_runs_employee" ON "payroll_runs" ("employee_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_payroll_runs_tenant_status" ON "payroll_runs" ("tenant_id", "payment_status");
--> statement-breakpoint

-- 3. Shift Schedules (Planned workforce rosters per outlet and date)
CREATE TABLE IF NOT EXISTS "shift_schedules" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "outlet_id" text NOT NULL REFERENCES "outlets"("id") ON DELETE RESTRICT,
  "outlet_name" text,
  "employee_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "employee_name" text NOT NULL,
  "date" text NOT NULL,
  "shift_name" text NOT NULL,
  "start_time" text NOT NULL,
  "end_time" text NOT NULL,
  "shift_wage" numeric(12, 2) DEFAULT '0' NOT NULL,
  "meal_allowance" numeric(12, 2) DEFAULT '0' NOT NULL,
  "transport_allowance" numeric(12, 2) DEFAULT '0' NOT NULL,
  "total_estimated_wage" numeric(12, 2) DEFAULT '0' NOT NULL,
  "status" text DEFAULT 'SCHEDULED' NOT NULL,
  "created_by_role" text DEFAULT 'OWNER' NOT NULL,
  "created_by_name" text NOT NULL,
  "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_shift_schedules_tenant_outlet_date" ON "shift_schedules" ("tenant_id", "outlet_id", "date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_shift_schedules_employee_date" ON "shift_schedules" ("employee_id", "date");
--> statement-breakpoint

-- 4. Shift Notifications (Broadcasts & wage confirmations to employees)
CREATE TABLE IF NOT EXISTS "shift_notifications" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "recipient_employee_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "schedule_id" text,
  "shift_wage_details" jsonb,
  "is_read" boolean DEFAULT false NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_shift_notifications_tenant_recipient" ON "shift_notifications" ("tenant_id", "recipient_employee_id", "is_read");
