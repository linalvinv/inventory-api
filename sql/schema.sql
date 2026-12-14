BEGIN;

SELECT pg_advisory_xact_lock(hashtext('inventory-api:setup'));

CREATE TABLE IF NOT EXISTS users (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND length(email) <= 254)
);

CREATE TABLE IF NOT EXISTS password_credentials (
    user_id integer PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    password_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS organizations (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
    legacy_import boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS organizations_single_legacy_import
    ON organizations (legacy_import) WHERE legacy_import;

CREATE TABLE IF NOT EXISTS organization_members (
    organization_id integer REFERENCES organizations (id),
    user_id integer REFERENCES users (id),
    role text NOT NULL CHECK (role IN ('admin', 'user')),
    PRIMARY KEY (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS organization_members_user ON organization_members (user_id, organization_id);

CREATE TABLE IF NOT EXISTS member_activity (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id integer NOT NULL,
    actor_user_id integer NOT NULL,
    action text NOT NULL,
    subject_type text NOT NULL CHECK (subject_type IN ('invoice', 'product', 'client', 'invitation', 'member')),
    subject_id integer NOT NULL,
    detail text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, actor_user_id) REFERENCES organization_members (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS member_activity_history
    ON member_activity (organization_id, actor_user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS organization_invites (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id integer NOT NULL REFERENCES organizations (id),
    email text NOT NULL,
    role text NOT NULL CHECK (role IN ('admin', 'user')),
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    UNIQUE (organization_id, email)
);

CREATE TABLE IF NOT EXISTS categories (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100)
);

CREATE TABLE IF NOT EXISTS products (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku text NOT NULL CHECK (sku ~ '^[A-Z0-9._-]{1,40}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
    category_id integer REFERENCES categories (id),
    price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 100000000),
    cost_cents integer NOT NULL CHECK (cost_cents BETWEEN 0 AND 100000000),
    quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    low_stock_threshold integer NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
    archived_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stock_movements (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id integer NOT NULL REFERENCES products (id),
    kind text NOT NULL CHECK (kind IN ('receipt', 'issue', 'adjustment', 'sale')),
    quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
    quantity_after integer NOT NULL CHECK (quantity_after >= 0),
    note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
        kind = 'adjustment'
        OR (kind = 'receipt' AND quantity_delta > 0)
        OR (kind IN ('issue', 'sale') AND quantity_delta < 0)
    )
);

CREATE INDEX IF NOT EXISTS stock_movements_product_history
    ON stock_movements (product_id, id DESC);

CREATE TABLE IF NOT EXISTS clients (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    contact_name text NOT NULL DEFAULT '' CHECK (length(contact_name) <= 160),
    email text NOT NULL DEFAULT '' CHECK (length(email) <= 254),
    phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 60),
    billing_address text NOT NULL DEFAULT '' CHECK (length(billing_address) <= 1000),
    notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
    archived_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoices (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id integer REFERENCES clients (id),
    client_snapshot jsonb CHECK (jsonb_typeof(client_snapshot) = 'object'),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'void')),
    payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
    currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
    subtotal_cents bigint NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
    discount_cents bigint NOT NULL DEFAULT 0 CHECK (discount_cents BETWEEN 0 AND subtotal_cents),
    tax_bps integer NOT NULL DEFAULT 0 CHECK (tax_bps BETWEEN 0 AND 10000),
    tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
    total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents = subtotal_cents - discount_cents + tax_cents),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    finalized_at timestamptz,
    voided_at timestamptz,
    void_reason text CHECK (length(btrim(void_reason)) BETWEEN 1 AND 500),
    CHECK (
        (status = 'draft' AND finalized_at IS NULL AND voided_at IS NULL AND void_reason IS NULL)
        OR (status = 'finalized' AND finalized_at IS NOT NULL AND voided_at IS NULL AND void_reason IS NULL)
        OR (status = 'void' AND finalized_at IS NOT NULL AND voided_at IS NOT NULL AND void_reason IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS invoice_items (
    invoice_id integer NOT NULL REFERENCES invoices (id),
    product_id integer NOT NULL REFERENCES products (id),
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
    unit_price_cents integer NOT NULL CHECK (unit_price_cents BETWEEN 0 AND 100000000),
    unit_cost_cents integer CHECK (unit_cost_cents BETWEEN 0 AND 100000000),
    product_sku text,
    product_name text,
    category_name text,
    PRIMARY KEY (invoice_id, product_id),
    CHECK (
        (unit_cost_cents IS NULL AND product_sku IS NULL AND product_name IS NULL AND category_name IS NULL)
        OR (unit_cost_cents IS NOT NULL AND product_sku IS NOT NULL AND product_name IS NOT NULL)
    )
);

ALTER TABLE stock_movements
    ADD COLUMN IF NOT EXISTS invoice_id integer REFERENCES invoices (id);

CREATE INDEX IF NOT EXISTS invoices_client_history ON invoices (client_id, id DESC);
CREATE INDEX IF NOT EXISTS invoices_finalized_at ON invoices (finalized_at) WHERE status = 'finalized';

DO $$
DECLARE
    legacy_id integer;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'categories'::regclass AND attname = 'organization_id' AND NOT attisdropped
    ) THEN
        ALTER TABLE categories ADD COLUMN organization_id integer REFERENCES organizations (id);
        ALTER TABLE products ADD COLUMN organization_id integer REFERENCES organizations (id);
        ALTER TABLE clients ADD COLUMN organization_id integer REFERENCES organizations (id);
        ALTER TABLE invoices ADD COLUMN organization_id integer REFERENCES organizations (id);
        ALTER TABLE stock_movements ADD COLUMN organization_id integer;
        ALTER TABLE invoice_items ADD COLUMN organization_id integer;

        IF EXISTS (SELECT 1 FROM categories UNION ALL SELECT 1 FROM products
                   UNION ALL SELECT 1 FROM clients UNION ALL SELECT 1 FROM invoices) THEN
            INSERT INTO organizations (name, legacy_import) VALUES ('Existing inventory', true)
                RETURNING id INTO legacy_id;
            UPDATE categories SET organization_id = legacy_id;
            UPDATE products SET organization_id = legacy_id;
            UPDATE clients SET organization_id = legacy_id;
            UPDATE invoices SET organization_id = legacy_id;
            UPDATE stock_movements SET organization_id = legacy_id;
            UPDATE invoice_items SET organization_id = legacy_id;
        END IF;

        ALTER TABLE categories ALTER COLUMN organization_id SET NOT NULL, ADD UNIQUE (organization_id, id);
        ALTER TABLE clients ALTER COLUMN organization_id SET NOT NULL, ADD UNIQUE (organization_id, id);
        ALTER TABLE products ALTER COLUMN organization_id SET NOT NULL, ADD UNIQUE (organization_id, id),
            DROP CONSTRAINT products_category_id_fkey,
            DROP CONSTRAINT IF EXISTS products_sku_key,
            ADD FOREIGN KEY (organization_id, category_id) REFERENCES categories (organization_id, id);
        ALTER TABLE invoices ALTER COLUMN organization_id SET NOT NULL, ADD UNIQUE (organization_id, id),
            DROP CONSTRAINT invoices_client_id_fkey,
            ADD FOREIGN KEY (organization_id, client_id) REFERENCES clients (organization_id, id);
        ALTER TABLE stock_movements ALTER COLUMN organization_id SET NOT NULL,
            DROP CONSTRAINT stock_movements_product_id_fkey,
            DROP CONSTRAINT stock_movements_invoice_id_fkey,
            ADD FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id),
            ADD FOREIGN KEY (organization_id, invoice_id) REFERENCES invoices (organization_id, id);
        ALTER TABLE invoice_items ALTER COLUMN organization_id SET NOT NULL,
            DROP CONSTRAINT invoice_items_invoice_id_fkey,
            DROP CONSTRAINT invoice_items_product_id_fkey,
            ADD FOREIGN KEY (organization_id, invoice_id) REFERENCES invoices (organization_id, id),
            ADD FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id);
        DROP INDEX IF EXISTS categories_name_unique;
    END IF;
END $$;

ALTER TABLE clients ADD COLUMN IF NOT EXISTS additional_emails text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS client_locations (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id integer NOT NULL,
    client_id integer NOT NULL,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    contact_name text NOT NULL DEFAULT '' CHECK (length(contact_name) <= 160),
    email text NOT NULL DEFAULT '' CHECK (length(email) <= 254),
    additional_emails text[] NOT NULL DEFAULT '{}',
    phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 60),
    billing_address text NOT NULL DEFAULT '' CHECK (length(billing_address) <= 1000),
    notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
    archived_at timestamptz,
    FOREIGN KEY (organization_id, client_id) REFERENCES clients (organization_id, id),
    UNIQUE (organization_id, client_id, id)
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'invoices'::regclass AND attname = 'client_location_id' AND NOT attisdropped
    ) THEN
        ALTER TABLE invoices ADD COLUMN client_location_id integer,
            ADD CHECK (client_location_id IS NULL OR client_id IS NOT NULL),
            ADD FOREIGN KEY (organization_id, client_id, client_location_id)
                REFERENCES client_locations (organization_id, client_id, id);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS categories_organization_name_unique ON categories (organization_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS products_organization_sku_unique ON products (organization_id, sku);
CREATE INDEX IF NOT EXISTS invoices_organization_history ON invoices (organization_id, id DESC);
CREATE INDEX IF NOT EXISTS invoices_organization_finalized ON invoices (organization_id, finalized_at)
    WHERE status = 'finalized';

COMMIT;
