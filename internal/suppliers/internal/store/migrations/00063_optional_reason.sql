-- +goose NO TRANSACTION
-- +goose Up

-- An administrator's reason is optional unless the platform asks for one (#1006), so the tables that keep it accept the
-- empty text and keep only the upper bound. The bound is added NOT VALID and validated in its own statement: the file
-- is not transactional, so the validation does not hold the lock the constraint was added under
-- (internal/platform/pg/README.md「在线迁移」).

ALTER TABLE suppliers.unit_values DROP CONSTRAINT unit_values_reason_check;
ALTER TABLE suppliers.unit_values ADD CONSTRAINT unit_values_reason_check CHECK (char_length(reason) <= 1000) NOT VALID;
ALTER TABLE suppliers.unit_values VALIDATE CONSTRAINT unit_values_reason_check;
