-- The public models pages' lines (docs/domains/suppliers.md「线路的公开资料」): a group selected once, so it has a
-- codename, of the platform or a site, never of an account's own provider key.

-- name: PublicEndpoints :many
SELECT e.id, g.codename::text AS codename, e.model_id
FROM suppliers.endpoints e
JOIN suppliers.supplier_groups g ON g.id = e.supplier_group_id
JOIN suppliers.suppliers s ON s.id = g.supplier_id
WHERE e.id = ANY(@ids::uuid[]) AND g.codename IS NOT NULL AND s.owner_scope <> 'account';

-- name: ModelPublicEndpoints :many
SELECT e.id, g.codename::text AS codename
FROM suppliers.endpoints e
JOIN suppliers.supplier_groups g ON g.id = e.supplier_group_id
JOIN suppliers.suppliers s ON s.id = g.supplier_id
WHERE e.model_id = @model_id AND g.codename IS NOT NULL AND s.owner_scope <> 'account';

-- name: LineProfiles :many
SELECT g.codename::text AS codename, coalesce(g.public_name, '')::text AS public_name, coalesce(g.region, '')::text AS region,
    g.trains_on_requests, g.retention_days
FROM suppliers.supplier_groups g JOIN suppliers.suppliers s ON s.id = g.supplier_id
WHERE g.codename IS NOT NULL AND s.owner_scope <> 'account'
ORDER BY g.codename;

-- name: SetLineProfile :many
UPDATE suppliers.supplier_groups g SET public_name = nullif(@public_name::text, ''), region = nullif(@region::text, ''),
    trains_on_requests = @trains_on_requests, retention_days = @retention_days
FROM suppliers.suppliers s
WHERE s.id = g.supplier_id AND g.codename = @codename::text AND s.owner_scope <> 'account'
RETURNING g.id, g.supplier_id, s.name AS supplier_name;
