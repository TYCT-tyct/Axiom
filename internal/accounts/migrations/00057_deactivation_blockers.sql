-- +goose Up

-- What blocks a deactivation that the personal account's scope cannot see: a site the account operates that is not
-- disabled, and a membership of an organization account (docs/domains/accounts.md「停用与注销」). The deactivation reads
-- them in its own transaction, under the user's lock, so it never takes a second connection while it holds one; like the
-- other lookups before a scope exists, the function runs as axiom_lookup and returns only the two answers.
GRANT CREATE ON SCHEMA accounts TO axiom_lookup;
GRANT SELECT (owner_account_id) ON TABLE accounts.sites TO axiom_lookup;
GRANT SELECT (user_id, account_kind) ON TABLE accounts.members TO axiom_lookup;
CREATE POLICY lookup ON accounts.members FOR SELECT TO axiom_lookup USING (true);

-- +goose StatementBegin
CREATE FUNCTION accounts.deactivation_blockers(user_id uuid, account_id uuid)
    RETURNS TABLE(owns_site boolean, team boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
        SELECT EXISTS(SELECT FROM accounts.sites s
                WHERE s.owner_account_id = deactivation_blockers.account_id AND s.status <> 'disabled'),
            EXISTS(SELECT FROM accounts.members m
                WHERE m.user_id = deactivation_blockers.user_id AND m.account_kind = 'organization')
    $$;
-- +goose StatementEnd

-- The grants come before the change of owner, which carries them over: run by the creator after it, they would not
-- apply to a function it no longer owns.
REVOKE ALL ON FUNCTION accounts.deactivation_blockers(uuid, uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION accounts.deactivation_blockers(uuid, uuid) TO axiom_app;
ALTER FUNCTION accounts.deactivation_blockers(uuid, uuid) OWNER TO axiom_lookup;
REVOKE CREATE ON SCHEMA accounts FROM axiom_lookup;
