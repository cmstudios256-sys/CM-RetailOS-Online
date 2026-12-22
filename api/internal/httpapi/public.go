package httpapi

import (
	"net/http"
	"strconv"
)

type publicWorkspaceResponse struct {
	ShopName string `json:"shopName"`
	Currency string `json:"currency"`
	Demo     bool   `json:"demo"`
}

type publicDashboardProduct struct {
	ID       int64   `json:"id"`
	Name     string  `json:"name"`
	Unit     string  `json:"unit"`
	Quantity float64 `json:"quantity"`
	MinStock float64 `json:"minStock"`
}

func (s *Server) publicWorkspace(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, publicWorkspaceResponse{
		ShopName: "My Shop",
		Currency: "UGX",
		Demo:     false,
	})
}

func (s *Server) publicDashboard(w http.ResponseWriter, _ *http.Request) {
	chart := make([]dashboardChartPoint, 24)
	for hour := range chart {
		chart[hour] = dashboardChartPoint{
			Label: strconv.Itoa(hour) + ":00",
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"productCount":     0,
		"lowStockCount":    0,
		"inventoryValue":   0,
		"todaySales":       0,
		"todayRevenue":     0,
		"currency":         "UGX",
		"revenue":          0,
		"profit":           0,
		"previousRevenue":  0,
		"previousProfit":   0,
		"orderCount":       0,
		"previousOrders":   0,
		"unitsSold":        0,
		"chart":            chart,
		"topProducts":      []dashboardTopProduct{},
		"profitByCategory": []dashboardProfitCategory{},
	})
}

func (s *Server) publicProducts(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string][]publicDashboardProduct{
		"products": {},
	})
}
