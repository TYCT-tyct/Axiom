-- +goose NO TRANSACTION
-- +goose Up

-- An administrator's reason is optional unless the platform asks for one (#1006), so the tables that keep it accept the
-- empty text and keep only the upper bound. The bound is added NOT VALID and validated in its own statement: the file
-- is not transactional, so the validation does not hold the lock the constraint was added under
-- (internal/platform/pg/README.md「在线迁移」).

ALTER TABLE billing.exchange_rates DROP CONSTRAINT exchange_rates_reason_check;
ALTER TABLE billing.exchange_rates ADD CONSTRAINT exchange_rates_reason_check CHECK (char_length(btrim(reason)) <= 1000) NOT VALID;
ALTER TABLE billing.exchange_rates VALIDATE CONSTRAINT exchange_rates_reason_check;

ALTER TABLE billing.price_versions DROP CONSTRAINT price_versions_reason_check;
ALTER TABLE billing.price_versions ADD CONSTRAINT price_versions_reason_check CHECK (char_length(reason) <= 1000) NOT VALID;
ALTER TABLE billing.price_versions VALIDATE CONSTRAINT price_versions_reason_check;

ALTER TABLE billing.pricing_rule_versions DROP CONSTRAINT pricing_rule_versions_reason_check;
ALTER TABLE billing.pricing_rule_versions ADD CONSTRAINT pricing_rule_versions_reason_check CHECK (char_length(reason) <= 1000) NOT VALID;
ALTER TABLE billing.pricing_rule_versions VALIDATE CONSTRAINT pricing_rule_versions_reason_check;

ALTER TABLE billing.subscription_refund_requests DROP CONSTRAINT subscription_refund_requests_reason_check;
ALTER TABLE billing.subscription_refund_requests ADD CONSTRAINT subscription_refund_requests_reason_check CHECK (char_length(reason) <= 1000) NOT VALID;
ALTER TABLE billing.subscription_refund_requests VALIDATE CONSTRAINT subscription_refund_requests_reason_check;

ALTER TABLE billing.subscription_refunds DROP CONSTRAINT subscription_refunds_reason_check;
ALTER TABLE billing.subscription_refunds ADD CONSTRAINT subscription_refunds_reason_check CHECK (char_length(reason) <= 1000) NOT VALID;
ALTER TABLE billing.subscription_refunds VALIDATE CONSTRAINT subscription_refunds_reason_check;
