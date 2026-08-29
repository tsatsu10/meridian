-- 0003_clients_engagements.sql
--
-- Project 1: the commercial anchor. A client is a COMPANY you
-- invoice; the person you email is a client_contacts row; the RBAC
-- `client` role is a third, separate thing.
--
-- Written as manual DDL rather than `drizzle-kit push` deliberately:
-- push cannot run without a TTY, and on this diff it reaches
-- `tablesResolver` — it wants to ask whether `clients` is a RENAME of
-- an existing table. Answering that wrong renames a live table instead
-- of creating a new one. Explicit CREATE TABLE has no such ambiguity.
--
-- Money is integer minor units. Time is seconds. (D14)
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS clients (
  id              text PRIMARY KEY,
  workspace_id    text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name            text NOT NULL,
  legal_name      text,
  -- ISO-4217, per client (D8). Frozen once an invoice exists.
  currency        text NOT NULL DEFAULT 'USD',
  billing_email   text,
  billing_address text,
  tax_reference   text,
  notes           text,
  -- Archived, never deleted: invoices reference clients permanently.
  is_archived     boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz DEFAULT now()
);

-- Two clients with the same name in one workspace is always a
-- mistake. lower() so "Acme" and "ACME" collide.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_client_workspace_name
  ON clients (workspace_id, lower(name));

CREATE INDEX IF NOT EXISTS idx_clients_workspace
  ON clients (workspace_id);

CREATE TABLE IF NOT EXISTS client_contacts (
  id         text PRIMARY KEY,
  client_id  text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name       text NOT NULL,
  email      text NOT NULL,
  role_title text,
  phone      text,
  is_primary boolean NOT NULL DEFAULT false,
  -- Bridges a contact to a login carrying the `client` role.
  -- Unused until Project 9; nullable forever.
  user_id    text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_contacts_client
  ON client_contacts (client_id);

-- At most one primary contact per client, unlimited others.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_client_primary_contact
  ON client_contacts (client_id) WHERE is_primary;

-- The commercial container. Rate, budget and terms live here rather
-- than on the project (a retainer covering four projects has one
-- budget) or on the client (one client can hold two differently
-- priced engagements).
CREATE TABLE IF NOT EXISTS engagements (
  id                         text PRIMARY KEY,
  workspace_id               text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id                  text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name                       text NOT NULL,
  -- 'retainer' | 'fixed_fee' | 'time_and_materials'
  type                       text NOT NULL,
  -- 'draft' | 'active' | 'paused' | 'closed'
  status                     text NOT NULL DEFAULT 'draft',
  starts_on                  timestamptz,
  ends_on                    timestamptz,
  -- Integer minor units. Never a float.
  default_bill_rate          integer,
  budget_amount              integer,
  -- Seconds. Hours are presented; seconds are stored.
  budget_seconds             integer,
  -- 'monthly' | 'quarterly' | 'none' — retainers only
  period                     text NOT NULL DEFAULT 'none',
  -- 'expire' | 'carry' | 'carry_capped' (D9)
  rollover                   text NOT NULL DEFAULT 'expire',
  rollover_cap_seconds       integer,
  -- 0 = no rounding. Applied per invoice line, never per entry (D13).
  rounding_increment_minutes integer NOT NULL DEFAULT 0,
  notes                      text,
  is_archived                boolean NOT NULL DEFAULT false,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_engagements_client
  ON engagements (client_id);

CREATE INDEX IF NOT EXISTS idx_engagements_workspace_status
  ON engagements (workspace_id, status);

-- D19: one timezone per workspace decides day boundaries and
-- billing-period ends. Without it "March" is undefined and an hour
-- logged at 00:30 UTC belongs to no particular day.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC';
