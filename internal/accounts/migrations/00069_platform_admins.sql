-- +goose Up

-- Whether a user holds the platform's admin role while able to sign in, and whether anyone else does: the one rule that
-- keeps an active administrator (docs/domains/accounts.md「停用与注销」). The admin's changes ask it in the platform scope,
-- and a user's own deactivation in their personal account's scope, which sees no other administrator; like the other
-- lookups that look past a scope, the function runs as axiom_lookup in the caller's transaction, after the caller took
-- the administrators' lock, and returns only the two answers.
GRANT CREATE ON SCHEMA accounts TO axiom_lookup;
GRANT SELECT (user_id, role_id, revoked_at) ON TABLE accounts.platform_grants TO axiom_lookup;
GRANT SELECT (id, name, builtin) ON TABLE accounts.roles TO axiom_lookup;
-- The function runs as axiom_lookup, which row-level security still binds; these policies let it see every grant.
-- Creating them changes only the catalog: the brief exclusive locks scan no rows.
CREATE POLICY lookup ON accounts.platform_grants FOR SELECT TO axiom_lookup USING (true);
CREATE POLICY lookup ON accounts.roles FOR SELECT TO axiom_lookup USING (true);

-- +goose StatementBegin
-- The argument is not trusted: outside the platform scope the user must be the owner of an account the transaction's
-- own scope holds, or there is no row, which the caller reads as a failure rather than as "not an administrator".
CREATE FUNCTION accounts.platform_admins(user_id uuid)
    RETURNS TABLE(admin boolean, others boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
        SELECT a.admin, a.others FROM (
            SELECT coalesce(bool_or(u.id = platform_admins.user_id), false) AS admin,
                coalesce(bool_or(u.id <> platform_admins.user_id), false) AS others
            FROM accounts.platform_grants g
            JOIN accounts.roles r ON r.id = g.role_id
            JOIN accounts.users u ON u.id = g.user_id
            WHERE r.name = 'admin' AND r.builtin AND g.revoked_at IS NULL AND u.status = 'active') a
        WHERE platform.in_platform_scope() OR EXISTS(SELECT FROM accounts.users o
            WHERE o.id = platform_admins.user_id AND o.account_id = ANY (platform.allowed_accounts()))
    $$;
-- +goose StatementEnd

-- The grants come before the change of owner, which carries them over: run by the creator after it, they would not
-- apply to a function it no longer owns.
REVOKE ALL ON FUNCTION accounts.platform_admins(uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION accounts.platform_admins(uuid) TO axiom_app;
ALTER FUNCTION accounts.platform_admins(uuid) OWNER TO axiom_lookup;
REVOKE CREATE ON SCHEMA accounts FROM axiom_lookup;
