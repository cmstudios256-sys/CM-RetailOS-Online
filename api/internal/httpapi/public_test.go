package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublicWorkspaceHasNoDemoShopSeed(t *testing.T) {
	server := New(nil, Config{})
	request := httptest.NewRequest(http.MethodGet, "/api/v1/public/workspace", nil)
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body: %s", response.Code, http.StatusOK, response.Body.String())
	}
	var workspace publicWorkspaceResponse
	if err := json.Unmarshal(response.Body.Bytes(), &workspace); err != nil {
		t.Fatalf("decode public workspace: %v", err)
	}
	if workspace.ShopName != "My Shop" || workspace.Currency != "UGX" || workspace.Demo {
		t.Fatalf("workspace = %+v, want an empty non-demo workspace", workspace)
	}
	if strings.Contains(response.Body.String(), "email") || strings.Contains(response.Body.String(), "shopId") {
		t.Fatalf("public workspace leaked account or tenant identifiers: %s", response.Body.String())
	}
}

func TestPublicDashboardStartsEmpty(t *testing.T) {
	server := New(nil, Config{})
	request := httptest.NewRequest(http.MethodGet, "/api/v1/public/dashboard", nil)
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body: %s", response.Code, http.StatusOK, response.Body.String())
	}
	for _, sample := range []string{`"productCount":0`, `"todayRevenue":0`, `"orderCount":0`, `"topProducts":[]`, `"profitByCategory":[]`} {
		if !strings.Contains(response.Body.String(), sample) {
			t.Errorf("empty dashboard response omitted %q: %s", sample, response.Body.String())
		}
	}
}

func TestPublicProductsAreEmptyWithoutPrivateFields(t *testing.T) {
	server := New(nil, Config{})
	request := httptest.NewRequest(http.MethodGet, "/api/v1/public/products", nil)
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body: %s", response.Code, http.StatusOK, response.Body.String())
	}
	for _, privateField := range []string{"costPrice", "sku", "barcode", "sellingPrice"} {
		if strings.Contains(response.Body.String(), `"`+privateField+`"`) {
			t.Errorf("public products response contains %q: %s", privateField, response.Body.String())
		}
	}
	if !strings.Contains(response.Body.String(), `"products":[]`) {
		t.Fatalf("public products response was not empty: %s", response.Body.String())
	}
}
