-- +goose Up

-- A deactivated account's remaining balance is forfeited in one ledger transaction of its own kind, keyed by the
-- account (docs/domains/billing.md「账本」). The kind is added NOT VALID and checked by 00052, so the swap takes no
-- scan under the strong lock (internal/platform/pg/README.md「在线迁移」). Old nodes never write it.
ALTER TABLE billing.transactions DROP CONSTRAINT transactions_kind_check,
    ADD CONSTRAINT transactions_kind_check CHECK (kind IN ('credit', 'settle', 'reverse', 'attempt_cost', 'cost_adjust',
        'expire', 'freeze', 'unfreeze', 'refund', 'chargeback', 'chargeback_reverse', 'plan_credit', 'plan_expire',
        'plan_refund', 'forfeit')) NOT VALID;
