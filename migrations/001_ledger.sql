CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);
CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','viewer')),
  UNIQUE(org,id)
);
CREATE TABLE sessions (
  digest text PRIMARY KEY,
  account uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires_at);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(org,email), UNIQUE(org,id)
);
CREATE TABLE plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  cents integer NOT NULL CHECK (cents BETWEEN 1 AND 100000000),
  cadence text NOT NULL CHECK (cadence IN ('monthly','annual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(org,name), UNIQUE(org,id)
);
CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  customer_id uuid NOT NULL, plan_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','canceled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org, customer_id) REFERENCES customers(org,id),
  FOREIGN KEY (org, plan_id) REFERENCES plans(org,id),
  UNIQUE(org,id)
);
CREATE UNIQUE INDEX one_live_plan ON subscriptions(org,customer_id,plan_id) WHERE status <> 'canceled';
CREATE INDEX subscriptions_plan ON subscriptions(org,plan_id);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY,
  org uuid NOT NULL REFERENCES organizations,
  subscription_id uuid NOT NULL,
  period date NOT NULL CHECK (extract(day from period)=1),
  cents integer NOT NULL CHECK (cents BETWEEN 1 AND 100000000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org,subscription_id) REFERENCES subscriptions(org,id),
  UNIQUE(org,subscription_id,period), UNIQUE(org,id)
);
CREATE INDEX open_invoices ON invoices(org) WHERE status='open';
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  invoice_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('approved','declined','pending')),
  source text NOT NULL CHECK (source IN ('dashboard','webhook','worker')),
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org,invoice_id) REFERENCES invoices(org,id),
  UNIQUE(org,source,request_id)
);
CREATE UNIQUE INDEX one_approval ON payments(org,invoice_id) WHERE outcome='approved';
CREATE INDEX payment_history ON payments(org,invoice_id,created_at DESC);

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  invoice_id uuid NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','done','failed','skipped')),
  simulate_fault boolean NOT NULL,
  run_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org,invoice_id) REFERENCES invoices(org,id)
);
CREATE UNIQUE INDEX one_queued ON jobs(org,invoice_id) WHERE status='queued';
CREATE INDEX due_jobs ON jobs(run_at,id) WHERE status='queued';

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES organizations,
  kind text NOT NULL,
  entity_id uuid NOT NULL,
  actor uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (org,actor) REFERENCES accounts(org,id)
);
CREATE INDEX event_feed ON events(org,created_at DESC,id);
CREATE INDEX customer_feed ON customers(org,created_at DESC,id);
CREATE INDEX plan_feed ON plans(org,created_at DESC,id);
CREATE INDEX subscription_feed ON subscriptions(org,created_at DESC,id);
CREATE INDEX invoice_feed ON invoices(org,created_at DESC,id);
CREATE INDEX payment_feed ON payments(org,created_at DESC,id);
CREATE INDEX job_feed ON jobs(org,created_at DESC,id);
