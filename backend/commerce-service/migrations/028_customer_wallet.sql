-- 028_customer_wallet.sql
-- Customer E-Wallet, Bank Linking, and Transactions for PBL6

CREATE TABLE IF NOT EXISTS customer_wallet (
    user_id UUID PRIMARY KEY,
    balance_vnd BIGINT NOT NULL DEFAULT 0 CHECK (balance_vnd >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_bank_link (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    bank_code VARCHAR(50) NOT NULL,
    account_number VARCHAR(50) NOT NULL,
    account_holder VARCHAR(150) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_transaction (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    type VARCHAR(30) NOT NULL, -- 'TOPUP', 'PAYMENT', 'REFUND', 'WITHDRAW'
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
    balance_after_vnd BIGINT NOT NULL CHECK (balance_after_vnd >= 0),
    reference_code VARCHAR(100) NOT NULL,
    order_id UUID,
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_topup_intent (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    reference_code VARCHAR(100) NOT NULL UNIQUE,
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
    qr_url TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_transaction_user ON wallet_transaction(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_bank_link_user ON wallet_bank_link(user_id);
CREATE INDEX IF NOT EXISTS idx_wallet_topup_intent_ref ON wallet_topup_intent(reference_code);
