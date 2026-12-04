-- +goose Up

-- What the public lines page says of a group besides its codename (docs/domains/suppliers.md「线路的公开资料」): the name
-- and region the operators give it, never the supplier's or the upstream's, and the data policy its terms state. NULL
-- is not recorded; the page then shows the codename, no region and「未知」.
-- migration-safety: supplier_groups holds one row per group of each supplier, a few hundred at most.
ALTER TABLE suppliers.supplier_groups
    ADD COLUMN public_name text CONSTRAINT supplier_groups_public_name_check CHECK (char_length(public_name) BETWEEN 1 AND 60),
    ADD COLUMN region text CONSTRAINT supplier_groups_region_check CHECK (char_length(region) BETWEEN 1 AND 60),
    ADD COLUMN trains_on_requests text NOT NULL DEFAULT 'unknown'
        CONSTRAINT supplier_groups_trains_on_requests_check CHECK (trains_on_requests IN ('yes', 'no', 'unknown')),
    ADD COLUMN retention_days integer CONSTRAINT supplier_groups_retention_days_check CHECK (retention_days BETWEEN 0 AND 3650);

GRANT UPDATE(public_name, region, trains_on_requests, retention_days) ON TABLE suppliers.supplier_groups TO axiom_app;
