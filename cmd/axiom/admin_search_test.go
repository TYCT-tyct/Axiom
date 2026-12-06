package main

import (
	"fmt"
	"math"
	"net/http"
	"net/url"
	"slices"
	"testing"
	"time"
	"uuid"

	"axiom/internal/observability"

	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/jsonx"
)

func TestAdminSearchSeparatesSupportAndOperator(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	owner := f.owner()
	f.addUser("support@example.com", "support")
	support := f.verified("support@example.com")
	request := "0198c0a8-0000-7000-8000-000000000001"
	f.run(fmt.Sprintf(`INSERT INTO observability.call_log
 (id,at,site_id,account_id,workspace_id,key_id,ip,request_class,used_tools,has_image,has_file,model,endpoint_id,attempt_count,usage,service_tier,price_nano,cost_nano,currency,free_of_charge,latency_ms,first_token_ms,consent_version,training_allowed,route)
 SELECT '%s',now(),site_id,id,uuidv7(),uuidv7(),'203.0.113.7','chat',false,false,false,'test-model',uuidv7(),2,'{}','standard',9007199254740993,789,'USD',false,12,0,'v',false,'{"operator":"private-route"}' FROM accounts.accounts LIMIT 1`, request))
	f.run(fmt.Sprintf(`INSERT INTO observability.call_attempt(request_id,at,attempt_seq,site_id,account_id,endpoint_id,supplier_id,source_class,egress,outcome,started_at,finished_at,first_token_ms)
 SELECT id,at,n,site_id,account_id,uuidv7(),uuidv7(),'official','direct','committed',at,at,0 FROM observability.call_log CROSS JOIN generate_series(1,2) n WHERE id='%s'`, request))
	rec := f.do(http.MethodGet, "/calls?request_id="+request, "", as(support))
	expectAdmin(t, "support search", rec, 200, "")
	checkSupportCall(t, rec.Body.Bytes())
	var list adminapi.AdminCallList
	decode(t, rec, &list)
	if list.Data == nil || len(*list.Data) != 1 || (*list.Data)[0].Price.Amount != "9007199254740993" {
		t.Fatal(rec.Body.String())
	}
	expectAdmin(t, "support cannot inspect", f.do(http.MethodGet, "/calls/"+request+"/trace", "", as(support)), 403, "")
	expectAdmin(t, "support cannot read audit", f.do(http.MethodGet, "/audit", "", as(support)), 403, "")
	checkOperatorSearch(t, f, owner, request)
}

// supportCallFields is what a support operator may see of one call: the summary's fields, never the operator's trace
// with its cost, route, supplier and endpoint (api/admin.yaml「AdminCallSummary」).
var supportCallFields = []string{"account_id", "at", "error_kind", "id", "latency_ms", "model", "price", "site_id"}

// supportCallLeak returns the field of the support list's one call that support may not see, or "" when the call
// carries only the summary's fields. It reads the decoded field names rather than the response text: a site or account
// ID is random and can spell the digits of a cost, which once failed a build on an ID ending in 789.
func supportCallLeak(body []byte) (string, error) {
	var page struct {
		Data []map[string]any `json:"data"`
	}
	if err := jsonx.Unmarshal(body, &page); err != nil {
		return "", err
	}
	if len(page.Data) != 1 {
		return "", fmt.Errorf("the list holds %d calls, want 1", len(page.Data))
	}
	for field := range page.Data[0] {
		if !slices.Contains(supportCallFields, field) {
			return field, nil
		}
	}
	return "", nil
}

// checkSupportCall requires the support list's call to carry those fields and nothing else.
func checkSupportCall(t *testing.T, body []byte) {
	t.Helper()
	leaked, err := supportCallLeak(body)
	if err != nil {
		t.Fatalf("support call list: %v: %s", err, body)
	}
	if leaked != "" {
		t.Errorf("support call carries %q: %s", leaked, body)
	}
}

// TestSupportCallLeak: the check reads field names, so a call whose IDs spell the cost's digits is still a summary,
// while any field of the operator's trace is a leak. The text search this replaced failed a train on an ID ending in
// 789, the cost's value.
func TestSupportCallLeak(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, body, leaked string
	}{
		{
			"an ID spelling the cost",
			`{"data":[{"id":"0198c0a8-0000-7000-8000-000000000789","site_id":"site_01m699415cevj8789n3wz58f60",` +
				`"price":{"amount":"9007199254740993","currency":"USD"}}]}`, "",
		},
		{"the operator's cost", `{"data":[{"id":"x","cost":{"amount":"789","currency":"USD"}}]}`, "cost"},
		{"the operator's route", `{"data":[{"id":"x","route":{"operator":"private-route"}}]}`, "route"},
		{"the operator's attempt", `{"data":[{"id":"x","endpoint_id":"0198c0a8-0000-7000-8000-000000000002"}]}`, "endpoint_id"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			leaked, err := supportCallLeak([]byte(tc.body))
			if err != nil || leaked != tc.leaked {
				t.Errorf("supportCallLeak = %q, %v; want %q", leaked, err, tc.leaked)
			}
		})
	}
}

func checkInvalidAdminSearch(t *testing.T, f adminFixture, owner session) {
	t.Helper()
	for _, query := range []string{"?since=tomorrow", "?since=2020-01-01T00:00:00Z", "?cursor=bogus", "?since=2026-10-30T00:00:00Z&until=2026-10-29T00:00:00Z"} {
		expectAdmin(t, "invalid call query", f.do(http.MethodGet, "/calls"+query, "", as(owner)), 400, "")
		expectAdmin(t, "invalid audit query", f.do(http.MethodGet, "/audit"+query, "", as(owner)), 400, "")
	}
}

func checkOperatorSearch(t *testing.T, f adminFixture, owner session, request string) {
	t.Helper()
	rec := f.do(http.MethodGet, "/calls/"+request+"/trace", "", as(owner))
	expectAdmin(t, "operator trace", rec, 200, "")
	var trace adminapi.AdminCallTrace
	decode(t, rec, &trace)
	if trace.Cost == nil || trace.Cost.Amount != "789" || trace.Attempts == nil || len(*trace.Attempts) != 2 || *(*trace.Attempts)[0].Seq != 1 || *(*trace.Attempts)[1].Seq != 2 {
		t.Fatal(rec.Body.String())
	}
	checkInvalidAdminSearch(t, f, owner)

	expectAdmin(t, "trace missing", f.do(http.MethodGet, "/calls/invalid/trace", "", as(owner)), 404, "")
	rec = f.do(http.MethodGet, "/audit?module=accounts&limit=1", "", as(owner))
	expectAdmin(t, "audit", rec, 200, "")
	var logs adminapi.AuditEntryList
	decode(t, rec, &logs)
	if logs.Data == nil || len(*logs.Data) != 1 {
		t.Fatal(rec.Body.String())
	}
	entry := (*logs.Data)[0]
	rec = f.do(http.MethodGet, "/audit/"+*entry.Id, "", as(owner))
	expectAdmin(t, "audit detail", rec, 200, "")
	expectAdmin(t, "audit missing", f.do(http.MethodGet, "/audit/invalid", "", as(owner)), 404, "")
}

func TestAdminSearchWindowBounds(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, query string
		valid       bool
	}{
		{"defaults", "", true},
		{"historical end", "until=2020-02-01T00:00:00Z", true},
		{"31 days", "since=2020-01-01T00:00:00Z&until=2020-02-01T00:00:00Z", true},
		{"too wide", "since=2020-01-01T00:00:00Z&until=2020-02-02T00:00:00Z", false},
		{"empty", "since=2020-01-01T00:00:00Z&until=2020-01-01T00:00:00Z", false},
		{"invalid cursor time", "cursor=" + (observability.Cursor{At: time.UnixMicro(math.MinInt64)}).String(), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v, err := url.ParseQuery(tc.query)
			if err != nil {
				t.Fatal(err)
			}
			since, until, _, err := adminSearchWindow(testSearchTime(t, v.Get("since")), testSearchTime(t, v.Get("until")), testSearchText(v.Get("cursor")))
			if (err == nil) != tc.valid {
				t.Fatalf("window: %v", err)
			}
			if tc.valid && v.Get("since") == "" && until.Sub(since) != 24*time.Hour {
				t.Fatalf("default window %s to %s", since, until)
			}
		})
	}
}

func testSearchTime(t *testing.T, raw string) *time.Time {
	t.Helper()
	if raw == "" {
		return nil
	}
	value, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		t.Fatal(err)
	}
	return &value
}

func testSearchText(raw string) *string {
	if raw == "" {
		return nil
	}
	return &raw
}

// TestAPendingCallsSummaryHasNoPrice: a call whose settlement never reached the log has no price to show, so its
// summary leaves the price out, as the pages expect of a call without one, rather than saying it cost nothing.
func TestAPendingCallsSummaryHasNoPrice(t *testing.T) {
	t.Parallel()
	for _, pending := range []bool{false, true} {
		body, err := summaryBody(observability.CallSummary{
			ID: uuid.NewV7(), Site: uuid.NewV7(), Account: uuid.NewV7(), At: time.Now(), Model: "m", Currency: "USD", Pending: pending,
		})
		if err != nil || (body.Price == nil) != pending {
			t.Errorf("pending %v: price %v (%v)", pending, body.Price, err)
		}
	}
}

func TestAuditBodyTargetName(t *testing.T) {
	for _, tc := range []struct {
		label  string
		name   *string
		detail jsonx.Raw
	}{
		{"legacy", nil, jsonx.Raw("{}")},
		{"named", new("Model A"), jsonx.Raw(`{"target_name":"Model A"}`)},
	} {
		t.Run(tc.label, func(t *testing.T) {
			body, err := auditBody(audit.Entry{TargetID: "m", TargetName: tc.name, Detail: tc.detail})
			if err != nil {
				t.Fatal(err)
			}
			data, err := jsonx.MarshalCanonical(body)
			if err != nil {
				t.Fatal(err)
			}
			var fields map[string]any
			if err := jsonx.Unmarshal(data, &fields); err != nil {
				t.Fatal(err)
			}
			name, found := fields["target_name"]
			if fields["target_id"] != "m" || found != (tc.name != nil) || found && name != *tc.name {
				t.Fatalf("unexpected audit entry: %s", data)
			}
		})
	}
}
