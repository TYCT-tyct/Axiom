-- name: BackfillUsage :one
-- The expression and ordering match call_log_admin_time; the scalar bound also prunes old partitions.
WITH batch AS MATERIALIZED (
    SELECT c.id, c.at, c.site_id, c.account_id, c.workspace_id, c.key_id, c.model, c.currency,
        c.error_kind = '' AS success, c.usage, c.physical_input, c.price_nano, c.billing_pending,
        c.endpoint_id, c.error_kind, c.attempt_count, c.latency_ms, c.first_token_ms, c.plugins
    FROM observability.call_log c
    WHERE c.at >= @after_at::timestamptz
        AND (c.at AT TIME ZONE 'UTC',c.id) > (timezone('UTC', @after_at::timestamptz),(@after_id::text)::uuid)
        AND (c.at AT TIME ZONE 'UTC',c.id) <= (
            SELECT until_at AT TIME ZONE 'UTC',until_id FROM observability.usage_backfill WHERE singleton)
        AND NOT c.usage_rollup_live
    ORDER BY c.at AT TIME ZONE 'UTC', c.id
    LIMIT @batch_size::int
), enqueued AS (
    INSERT INTO observability.usage_journal
        (site_id,account_id,workspace_id,key_id,model,at,currency,success,usage,physical_input,price_nano,
        billing_pending,endpoint_id,error_kind,attempt_count,latency_ms,first_token_ms,plugins,request_id)
    SELECT site_id,account_id,workspace_id,key_id,model,at,currency,success,usage,physical_input,price_nano,
        billing_pending,endpoint_id,error_kind,attempt_count,latency_ms,first_token_ms,plugins,id
    FROM batch
    RETURNING 1
), last_row AS (
    SELECT at,id FROM batch ORDER BY at DESC,id DESC LIMIT 1
)
UPDATE observability.usage_backfill SET
    at = coalesce((SELECT at FROM last_row), usage_backfill.at),
    id = coalesce((SELECT id FROM last_row), usage_backfill.id),
    done = (SELECT count(*) FROM batch) < @batch_size::int
WHERE singleton
RETURNING done, (SELECT count(*)::int FROM enqueued) AS enqueued;

-- name: ConsumeUsageJournal :one
WITH batch AS (
    DELETE FROM observability.usage_journal
    WHERE id IN (SELECT id FROM observability.usage_journal ORDER BY id LIMIT @batch_size::int)
    RETURNING *
), rolled AS (
    INSERT INTO observability.usage_hourly AS h
        (site_id,account_id,hour,workspace_id,key_id,model,currency,requests,successes,
        input,output,cache_read,cache_write,cache_rate_requests,cache_rate_read,cache_rate_input,spend,tokens)
    SELECT site_id,account_id,date_trunc('hour',at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
        workspace_id,key_id,model,currency,count(*),count(*) FILTER (WHERE success),
        sum(CASE WHEN usage ? 'input' OR usage ? 'audio_in' OR usage ? 'image_in'
            THEN coalesce((usage->>'input')::numeric,0) + coalesce((usage->>'audio_in')::numeric,0)
                + coalesce((usage->>'image_in')::numeric,0) END),
        sum(CASE WHEN usage ? 'output' OR usage ? 'reasoning' OR usage ? 'audio_out' OR usage ? 'image_out'
            THEN coalesce((usage->>'output')::numeric,0) + coalesce((usage->>'reasoning')::numeric,0)
                + coalesce((usage->>'audio_out')::numeric,0) + coalesce((usage->>'image_out')::numeric,0) END),
        sum((usage->>'cache_read')::numeric),
        sum(CASE WHEN usage ? 'cache_write' OR usage ? 'cache_write_1h'
            THEN coalesce((usage->>'cache_write')::numeric,0) + coalesce((usage->>'cache_write_1h')::numeric,0) END),
        count(*) FILTER (WHERE usage ? 'cache_read' AND physical_input >= 0),
        coalesce(sum((usage->>'cache_read')::numeric) FILTER (WHERE physical_input >= 0),0),
        coalesce(sum(physical_input::numeric) FILTER (WHERE usage ? 'cache_read' AND physical_input >= 0),0),
        sum(price_nano::numeric), sum(observability.call_tokens(usage, physical_input))
    FROM batch
    WHERE NOT billing_pending -- a pending call's usage and price were never known (README「写入」)
    GROUP BY site_id,account_id,date_trunc('hour',at AT TIME ZONE 'UTC'),workspace_id,key_id,model,currency
    ORDER BY account_id,date_trunc('hour',at AT TIME ZONE 'UTC'),site_id,workspace_id,key_id,model,currency
    ON CONFLICT (account_id,hour,site_id,workspace_id,key_id,model,currency) DO UPDATE SET
        requests=h.requests+excluded.requests,successes=h.successes+excluded.successes,
        input=CASE WHEN h.input IS NOT NULL OR excluded.input IS NOT NULL THEN coalesce(h.input,0)+coalesce(excluded.input,0) END,
        output=CASE WHEN h.output IS NOT NULL OR excluded.output IS NOT NULL THEN coalesce(h.output,0)+coalesce(excluded.output,0) END,
        cache_read=CASE WHEN h.cache_read IS NOT NULL OR excluded.cache_read IS NOT NULL THEN coalesce(h.cache_read,0)+coalesce(excluded.cache_read,0) END,
        cache_write=CASE WHEN h.cache_write IS NOT NULL OR excluded.cache_write IS NOT NULL THEN coalesce(h.cache_write,0)+coalesce(excluded.cache_write,0) END,
        cache_rate_requests=h.cache_rate_requests+excluded.cache_rate_requests,
        cache_rate_read=h.cache_rate_read+excluded.cache_rate_read,cache_rate_input=h.cache_rate_input+excluded.cache_rate_input,
        spend=h.spend+excluded.spend,
        tokens=h.tokens+excluded.tokens -- a row without them, from before 00051, keeps none (docs/domains/observability.md「监控汇总」)
    RETURNING 1
), first_tokens_by_account AS (
    -- The calls that produced a first token, counted where usage_hourly counts them: a pending call is left out.
    INSERT INTO observability.usage_first_token_hourly AS f (account_id,hour,site_id,workspace_id,key_id,model,bin,calls)
    SELECT account_id, date_trunc('hour',at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', site_id, workspace_id, key_id, model,
        width_bucket(first_token_ms, @bounds::int[])::smallint, count(*)
    FROM batch
    WHERE first_token_ms > 0 AND NOT billing_pending
    GROUP BY 1, 2, 3, 4, 5, 6, 7
    ORDER BY 1, 2, 3, 4, 5, 6, 7
    ON CONFLICT (account_id,hour,site_id,workspace_id,key_id,model,bin) DO UPDATE SET calls=f.calls+excluded.calls
    RETURNING 1
), calls AS (
    -- A call switched when one of its attempts was on another endpoint than the last; a retry with another key on the
    -- same endpoint is not a switch. The attempts were written in the call's own transaction. A row journaled before
    -- 00051 names no call and stays out of the monitor's rollups.
    SELECT b.at, b.site_id, b.endpoint_id, b.error_kind, b.latency_ms, b.first_token_ms, b.currency, b.plugins,
        b.attempt_count > 1 AND EXISTS (SELECT 1 FROM observability.call_attempt a
            WHERE a.request_id = b.request_id AND a.at = b.at AND a.endpoint_id <> b.endpoint_id) AS switched,
        observability.call_tokens(b.usage, b.physical_input) AS tokens,
        b.request_id, b.model, b.usage, b.physical_input, b.billing_pending, b.attempt_count
    FROM batch b
    WHERE b.request_id IS NOT NULL
), bucketed AS (
    -- The monitor's windows reach back an hour of minutes and a day of hours; a record older than its width's keep
    -- (a spill replayed after an outage) is not rolled into it. PruneMonitor deletes on the same bounds.
    SELECT c.endpoint_id, c.error_kind, c.switched, c.latency_ms, c.first_token_ms, c.tokens, w AS width,
        date_bin(make_interval(secs => w), c.at, '1970-01-01T00:00:00Z'::timestamptz) AS bucket
    FROM calls c CROSS JOIN unnest(ARRAY[60, 3600]::int[]) AS w
    WHERE c.at >= now() - CASE w WHEN 60 THEN interval '2 hours' ELSE interval '48 hours' END
), counted AS (
    INSERT INTO observability.monitor_counts AS m (width,bucket,endpoint_id,error_kind,calls,switched,tokens)
    SELECT width, bucket, endpoint_id, error_kind, count(*), count(*) FILTER (WHERE switched), sum(tokens)
    FROM bucketed
    GROUP BY width, bucket, endpoint_id, error_kind
    ORDER BY width, bucket, endpoint_id, error_kind
    ON CONFLICT (width,bucket,endpoint_id,error_kind) DO UPDATE SET
        calls=m.calls+excluded.calls, switched=m.switched+excluded.switched, tokens=m.tokens+excluded.tokens
    RETURNING 1
), timed AS (
    -- Measure 1 is the time to first token of a call that had one, 2 the total time of a call that succeeded.
    INSERT INTO observability.monitor_latency AS m (width,bucket,measure,endpoint_id,bin,calls)
    SELECT b.width, b.bucket, v.measure, b.endpoint_id, width_bucket(v.ms, @bounds::int[])::smallint, count(*)
    FROM bucketed b CROSS JOIN LATERAL (VALUES (1::smallint, b.first_token_ms, b.first_token_ms > 0),
        (2::smallint, b.latency_ms, b.error_kind = '')) AS v(measure, ms, kept)
    WHERE v.kept
    GROUP BY 1, 2, 3, 4, 5
    ORDER BY 1, 2, 3, 4, 5
    ON CONFLICT (width,bucket,measure,endpoint_id,bin) DO UPDATE SET calls=m.calls+excluded.calls
    RETURNING 1
), first_tokens AS (
    INSERT INTO observability.first_token_hourly AS f (site_id,hour,bin,calls)
    SELECT site_id, date_trunc('hour',at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
        width_bucket(first_token_ms, @bounds::int[])::smallint, count(*)
    FROM calls WHERE first_token_ms > 0
    GROUP BY 1, 2, 3
    ORDER BY 1, 2, 3
    ON CONFLICT (site_id,hour,bin) DO UPDATE SET calls=f.calls+excluded.calls
    RETURNING 1
), plugin_runs AS (
    -- A successful run without a price is one whose charge the gateway could not tell apart (docs/domains/observability.md「监控汇总」).
    INSERT INTO observability.plugin_hourly AS p (hour,plugin,currency,calls,failures,uses,ms,timed,price,unpriced)
    SELECT date_trunc('hour',c.at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', r->>'plugin', c.currency, count(*),
        count(*) FILTER (WHERE NOT (r->>'ok')::boolean), coalesce(sum((r->>'uses')::numeric),0),
        coalesce(sum((r->>'ms')::numeric),0), count(r->'ms'), coalesce(sum((r->>'price_nano')::numeric),0),
        count(*) FILTER (WHERE (r->>'ok')::boolean AND NOT r ? 'price_nano')
    FROM calls c CROSS JOIN LATERAL jsonb_array_elements(c.plugins) AS r
    GROUP BY 1, 2, 3
    ORDER BY 1, 2, 3
    ON CONFLICT (hour,plugin,currency) DO UPDATE SET
        calls=p.calls+excluded.calls, failures=p.failures+excluded.failures, uses=p.uses+excluded.uses,
        ms=p.ms+excluded.ms, timed=p.timed+excluded.timed, price=p.price+excluded.price,
        unpriced=p.unpriced+excluded.unpriced
    RETURNING 1
), counted_attempts AS (
    -- The models pages' rollups (docs/domains/model-pages.md「汇总表」), keyed by the line's endpoint, which names
    -- the model it served; a call no line answered keeps the name the client wrote instead. An attempt counts for its
    -- line when it succeeded or failed on the supplier's side; a rate limit, a refused request or a client that left
    -- says nothing of the line. The attempts were written in the call's own transaction.
    SELECT c.request_id, c.site_id, c.at, a.endpoint_id, a.error_kind <> '' AS failed
    FROM calls c JOIN observability.call_attempt a ON a.request_id = c.request_id AND a.at = c.at
    WHERE c.at >= now() - interval '400 days'
        AND ((a.outcome = 'committed' AND a.error_kind = '') OR a.error_kind IN ('upstream_error', 'timeout', 'transport'))
), outputs AS (
    -- A pending call's usage was never known: it counts as a call, with no tokens. A call the client left has no error
    -- kind, but its attempt the leaving ended has `cancelled`: it neither succeeded nor failed, as the line's attempt.
    SELECT c.request_id, c.site_id, c.at, c.endpoint_id, c.error_kind, c.latency_ms, c.first_token_ms, c.usage,
        c.physical_input, c.billing_pending,
        c.error_kind = '' AND NOT EXISTS (SELECT 1 FROM observability.call_attempt a
            WHERE a.request_id = c.request_id AND a.at = c.at AND a.error_kind = 'cancelled') AS succeeded,
        CASE WHEN c.endpoint_id = '00000000-0000-0000-0000-000000000000' THEN c.model ELSE '' END AS model,
        (c.at AT TIME ZONE 'UTC')::date AS day,
        date_trunc('hour', c.at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS hour,
        CASE WHEN c.billing_pending THEN 0 ELSE c.tokens END AS counted_tokens,
        CASE WHEN c.billing_pending THEN 0 ELSE
            coalesce((c.usage->>'output')::numeric,0) + coalesce((c.usage->>'reasoning')::numeric,0)
            + coalesce((c.usage->>'audio_out')::numeric,0) + coalesce((c.usage->>'image_out')::numeric,0) END AS output_tokens
    FROM calls c
    WHERE c.at >= now() - interval '400 days'
), public_calls AS (
    -- A reply is timed for its speed when it succeeded, streamed, and had at least 50 output tokens after its first, as
    -- quality times an endpoint. The tokens are parted so the parts add up to them: the prompt is the tokens less the
    -- output, its cache reads and then its cache writes are taken from it as far as it reaches (a reported cache can
    -- overlap), and the rest is input.
    SELECT o.*, o.succeeded AND NOT o.billing_pending AND o.first_token_ms > 0 AND o.latency_ms > o.first_token_ms
            AND o.output_tokens >= 50 AS timed,
        o.counted_tokens - o.output_tokens - r.cache_read - w.cache_write AS input_part, r.cache_read AS cache_read_part,
        w.cache_write AS cache_write_part
    FROM outputs o
    CROSS JOIN LATERAL (SELECT least(CASE WHEN o.billing_pending THEN 0 ELSE coalesce((o.usage->>'cache_read')::numeric,0) END,
        o.counted_tokens - o.output_tokens) AS cache_read) r
    CROSS JOIN LATERAL (SELECT least(CASE WHEN o.billing_pending THEN 0 ELSE coalesce((o.usage->>'cache_write')::numeric,0)
        + coalesce((o.usage->>'cache_write_1h')::numeric,0) END, o.counted_tokens - o.output_tokens - r.cache_read) AS cache_write) w
), public_days AS (
    -- One insert per row key: the call's own counts and its attempts' are summed before they are written.
    INSERT INTO observability.public_daily AS d (site_id,day,model,endpoint_id,requests,successes,failures,tokens,input,
        cache_read,cache_write,output,cache_rate_read,cache_rate_input,attempts,attempt_failures)
    SELECT site_id, day, model, endpoint_id, sum(requests), sum(successes), sum(failures), sum(tokens), sum(input),
        sum(cache_read), sum(cache_write), sum(output), sum(cache_rate_read), sum(cache_rate_input), sum(attempts),
        sum(attempt_failures)
    FROM (
        SELECT site_id, day, model, endpoint_id, 1 AS requests, succeeded::int AS successes,
            (error_kind IN ('upstream_error', 'timeout', 'no_endpoint'))::int AS failures, counted_tokens AS tokens,
            input_part AS input, cache_read_part AS cache_read, cache_write_part AS cache_write, output_tokens AS output,
            CASE WHEN usage ? 'cache_read' AND physical_input >= 0 AND NOT billing_pending
                THEN (usage->>'cache_read')::numeric ELSE 0 END AS cache_rate_read,
            CASE WHEN usage ? 'cache_read' AND physical_input >= 0 AND NOT billing_pending
                THEN physical_input::numeric ELSE 0 END AS cache_rate_input,
            0 AS attempts, 0 AS attempt_failures
        FROM public_calls
        UNION ALL
        SELECT site_id, (at AT TIME ZONE 'UTC')::date, '', endpoint_id, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, failed::int
        FROM counted_attempts
    ) parts
    GROUP BY 1, 2, 3, 4
    ORDER BY 1, 2, 3, 4
    ON CONFLICT (site_id,day,model,endpoint_id) DO UPDATE SET
        requests=d.requests+excluded.requests, successes=d.successes+excluded.successes,
        failures=d.failures+excluded.failures, tokens=d.tokens+excluded.tokens, input=d.input+excluded.input,
        cache_read=d.cache_read+excluded.cache_read, cache_write=d.cache_write+excluded.cache_write,
        output=d.output+excluded.output,
        cache_rate_read=d.cache_rate_read+excluded.cache_rate_read,
        cache_rate_input=d.cache_rate_input+excluded.cache_rate_input,
        attempts=d.attempts+excluded.attempts, attempt_failures=d.attempt_failures+excluded.attempt_failures
    RETURNING 1
), public_speeds AS (
    -- Every timed call had a line. Measure 2 is hundredths of a token a second, so the bins hold 0.1 to 10000 a second.
    INSERT INTO observability.public_speed_hourly AS s (site_id,hour,endpoint_id,measure,bin,calls)
    SELECT p.site_id, p.hour, p.endpoint_id, v.measure,
        width_bucket(least(round(v.value), 2000000000)::int, @bounds::int[])::smallint, count(*)
    FROM public_calls p CROSS JOIN LATERAL (VALUES
        (1::smallint, p.first_token_ms::numeric, p.first_token_ms > 0),
        (2::smallint, p.output_tokens * 100000 / nullif(p.latency_ms - p.first_token_ms, 0), p.timed),
        (3::smallint, p.first_token_ms + 500 * (p.latency_ms - p.first_token_ms) / nullif(p.output_tokens, 0), p.timed),
        (4::smallint, p.latency_ms::numeric, p.succeeded AND p.first_token_ms = 0)) AS v(measure, value, kept)
    WHERE v.kept AND p.at >= now() - interval '31 days' AND p.endpoint_id <> '00000000-0000-0000-0000-000000000000'
    GROUP BY 1, 2, 3, 4, 5
    ORDER BY 1, 2, 3, 4, 5
    ON CONFLICT (site_id,hour,endpoint_id,measure,bin) DO UPDATE SET calls=s.calls+excluded.calls
    RETURNING 1
), public_tokens AS (
    INSERT INTO observability.public_tokens_hourly AS t (site_id,hour,endpoint_id,tokens)
    SELECT site_id, hour, endpoint_id, sum(counted_tokens)
    FROM public_calls
    WHERE at >= now() - interval '48 hours' AND counted_tokens > 0
        AND endpoint_id <> '00000000-0000-0000-0000-000000000000'
    GROUP BY 1, 2, 3
    ORDER BY 1, 2, 3
    ON CONFLICT (site_id,hour,endpoint_id) DO UPDATE SET tokens=t.tokens+excluded.tokens
    RETURNING 1
), public_rescued AS (
    INSERT INTO observability.public_rescues AS r (site_id,day,failed_endpoint,rescue_endpoint,calls)
    SELECT p.site_id, p.day, a.endpoint_id, p.endpoint_id, count(DISTINCT p.request_id)
    FROM public_calls p JOIN counted_attempts a ON a.request_id = p.request_id
    WHERE p.succeeded AND a.failed AND a.endpoint_id <> p.endpoint_id AND p.at >= now() - interval '31 days'
    GROUP BY 1, 2, 3, 4
    ORDER BY 1, 2, 3, 4
    ON CONFLICT (site_id,day,failed_endpoint,rescue_endpoint) DO UPDATE SET calls=r.calls+excluded.calls
    RETURNING 1
)
SELECT count(*)::int FROM batch;

-- name: PrunePublic :exec
-- The models pages' rows older than each table's keep (migration 00058) answer no page.
WITH days AS (
    DELETE FROM observability.public_daily WHERE day < (now() AT TIME ZONE 'UTC')::date - 400
), speeds AS (
    DELETE FROM observability.public_speed_hourly WHERE hour < now() - interval '31 days'
), tokens AS (
    DELETE FROM observability.public_tokens_hourly WHERE hour < now() - interval '48 hours'
)
DELETE FROM observability.public_rescues WHERE day < (now() AT TIME ZONE 'UTC')::date - 31;

-- name: PruneMonitor :exec
-- The monitor's minute rows older than two hours and hour rows older than two days answer no window.
DELETE FROM observability.monitor_counts
WHERE (width = 60 AND bucket < now() - interval '2 hours') OR (width = 3600 AND bucket < now() - interval '48 hours');

-- name: PruneMonitorLatency :exec
DELETE FROM observability.monitor_latency
WHERE (width = 60 AND bucket < now() - interval '2 hours') OR (width = 3600 AND bucket < now() - interval '48 hours');

-- name: ReadUsageStatistics :many
WITH selected AS (
    SELECT *, hour < @since::timestamptz AS previous,
        date_trunc(@granularity::text,hour AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS bucket,
        CASE @group_by::text WHEN 'model' THEN model WHEN 'key' THEN key_id::text
            WHEN 'workspace' THEN workspace_id::text ELSE '' END::text AS group_name
    FROM observability.usage_hourly
    WHERE account_id = (@account_id::text)::uuid
        AND hour >= @start_at::timestamptz AND hour < @until::timestamptz
        AND (@model::text = '' OR model = @model)
        AND (@key_id::text = '' OR key_id = nullif(@key_id,'')::uuid)
        AND (@workspace_id::text = '' OR workspace_id = nullif(@workspace_id,'')::uuid)
)
SELECT previous, grouping(bucket)::int AS total,
    coalesce(bucket,'0001-01-01T00:00:00Z')::timestamptz AS bucket,
    coalesce(group_name,'')::text AS group_name, currency,
    sum(requests)::text AS requests,sum(successes)::text AS successes,sum(spend)::text AS spend,
    coalesce(sum(input)::text,'')::text AS input,coalesce(sum(output)::text,'')::text AS output,
    coalesce(sum(cache_read)::text,'')::text AS cache_read,coalesce(sum(cache_write)::text,'')::text AS cache_write,
    sum(cache_rate_requests)::text AS cache_rate_requests,
    sum(cache_rate_read)::text AS cache_rate_read,sum(cache_rate_input)::text AS cache_rate_input
FROM selected
GROUP BY GROUPING SETS ((previous,currency,bucket,group_name),(previous,currency))
HAVING NOT previous OR grouping(bucket)=1
ORDER BY previous,total DESC,bucket,group_name,currency
LIMIT @group_limit;

-- name: ReadUsageFirstTokens :many
-- The window's calls by latency bin, under the filters ReadUsageStatistics takes; the caller reads the median from them.
SELECT bin, sum(calls)::bigint AS calls
FROM observability.usage_first_token_hourly
WHERE account_id = (@account_id::text)::uuid
    AND hour >= @since::timestamptz AND hour < @until::timestamptz
    AND (@model::text = '' OR model = @model)
    AND (@key_id::text = '' OR key_id = nullif(@key_id,'')::uuid)
    AND (@workspace_id::text = '' OR workspace_id = nullif(@workspace_id,'')::uuid)
GROUP BY bin
ORDER BY bin;
