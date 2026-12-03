import { useCallback, useEffect, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

import billingService from "../../billing/billingService";

function RevenueChart() {
  const [period, setPeriod] = useState("week");
  const [revenueData, setRevenueData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchRevenue = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await billingService.getRevenueOverview(period);

      setRevenueData(response.data || []);
    } catch (err) {
      console.error("Fetch revenue overview error:", err);
      setError(err.response?.data?.message || "Unable to load revenue data.");
      setRevenueData([]);
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    fetchRevenue();
  }, [fetchRevenue]);

  const formatCurrency = (value) => `₹${Number(value).toLocaleString("en-IN")}`;

  return (
    <div className="revenue-chart-card">
      <div className="chart-header">
        <div>
          <h3>Revenue Overview</h3>
          <p>Daily revenue performance</p>
        </div>

        <select
          value={period}
          onChange={(event) => setPeriod(event.target.value)}
          aria-label="Revenue period"
        >
          <option value="week">This Week</option>
          <option value="month">This Month</option>
        </select>
      </div>

      <div className="chart-container">
        {loading ? (
          <div className="chart-message app-loading">
            <span className="app-spinner app-spinner-sm" />
            <span>Loading revenue...</span>
          </div>
        ) : error ? (
          <div className="chart-message chart-error">{error}</div>
        ) : revenueData.length === 0 ? (
          <div className="chart-message">
            No revenue data available for this period.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={revenueData}
              margin={{ top: 15, right: 10, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient
                  id="revenueGradient"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor="#C58B5A" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#C58B5A" stopOpacity={0} />
                </linearGradient>
              </defs>

              <CartesianGrid
                stroke="#E7E1DA"
                strokeDasharray="4 4"
                vertical={false}
              />

              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#737B84", fontSize: 11 }}
                dy={10}
              />

              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#737B84", fontSize: 11 }}
                tickFormatter={(value) => `₹${value / 1000}k`}
                width={48}
              />

              <Tooltip
                formatter={(value) => [formatCurrency(value), "Revenue"]}
                contentStyle={{
                  border: "1px solid #E7E1DA",
                  borderRadius: "10px",
                  fontSize: "12px",
                }}
              />

              <Area
                type="monotone"
                dataKey="revenue"
                stroke="#C58B5A"
                strokeWidth={2.5}
                fill="url(#revenueGradient)"
                activeDot={{ r: 5, fill: "#C58B5A" }}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export default RevenueChart;
