-- +goose NO TRANSACTION
-- +goose Up

-- The models page's price trend reads one model's reference prices in one currency by time (PriceHistory). Built
-- concurrently so a live node keeps writing prices (internal/platform/pg/README.md「在线迁移」).
CREATE INDEX CONCURRENTLY IF NOT EXISTS reference_price_model_time
    ON catalog.reference_price (model_id, currency, published_at);
