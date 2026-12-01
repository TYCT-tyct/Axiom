package main

import (
	"net/http"
	"testing"
)

// TestOperationsOfEveryModuleTakeNoReason: the tables that keep a reason beside a change, in catalog and billing, accept
// the empty one the platform allows by default (their constraints once demanded text), and what is audited holds none.
func TestOperationsOfEveryModuleTakeNoReason(t *testing.T) {
	t.Parallel()
	f := newPricingFixture(t)
	for _, c := range []struct{ name, method, path, body string }{
		{"a vendor", http.MethodPut, "/authors/acme-labs", `{"name":"Acme Labs"}`},
		{"an exchange rate", http.MethodPost, "/pricing/exchange-rates", `{"base":"USD","quote":"CNY","numerator":"71","denominator":"10","expected_version":0,"kind":"initial"}`},
		{"a pricing rule", http.MethodPost, "/pricing/rules", `{"rule":` + ruleJSON(`{"kind":"model","id":"`+f.model+`"}`, everything, faced) + `}`},
	} {
		rec := f.change(f.s, c.method, c.path, c.body, newKey())
		if rec.Code != http.StatusOK && rec.Code != http.StatusCreated {
			t.Errorf("%s without a reason: %d %s", c.name, rec.Code, rec.Body)
		}
	}
	if got := f.text("SELECT count(*)::text FROM catalog.change WHERE reason = ''"); got == "0" {
		t.Error("the catalog's change history kept no entry with the empty reason")
	}
	if got := f.text("SELECT count(*)::text FROM billing.exchange_rates WHERE reason = ''"); got != "1" {
		t.Errorf("%s exchange rates with the empty reason, want 1", got)
	}
	if got := f.text("SELECT count(*)::text FROM billing.pricing_rule_versions WHERE reason = ''"); got != "1" {
		t.Errorf("%s rule versions with the empty reason, want 1", got)
	}
}
