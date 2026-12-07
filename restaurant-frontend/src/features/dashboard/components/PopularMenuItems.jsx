
import { useCallback, useEffect, useState } from "react";
import orderService from "../../orders/orderService";

function PopularMenuItems() {
  const [popularItems, setPopularItems] = useState([]);
  const [period, setPeriod] = useState("week");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchPopularItems = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await orderService.getPopularMenuItems(period);

      setPopularItems(response.data || []);
    } catch (err) {
      console.error("Fetch popular menu items error:", err);

      setError(
        err.response?.data?.message ||
          "Unable to load popular menu items."
      );

      setPopularItems([]);
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    fetchPopularItems();
  }, [fetchPopularItems]);

  return (
    <div className="popular-items-card">
      <div className="section-card-header">
        <div>
          <h3>Popular Menu Items</h3>
          <p>Best-performing dishes this {period}</p>
        </div>
        <label className="popular-items-period-control">
          <select
            className="popular-items-period-select"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            aria-label="Popular menu period"
          >
            <option value="week">This week</option>
            <option value="month">This month</option>
          </select>
        </label>
      </div>

      {loading ? (
        <div className="popular-items-message app-loading">
          <span className="app-spinner app-spinner-sm" />
          <span>Loading popular items...</span>
        </div>
      ) : error ? (
        <div className="popular-items-message popular-items-error">
          {error}
        </div>
      ) : popularItems.length === 0 ? (
        <div className="popular-items-message">
          No orders found for this {period}.
        </div>
      ) : (
        <div className="popular-items-list">
          {popularItems.map((item, index) => (
            <div className="popular-item" key={item.name}>
              <div className="popular-item-info">
                <div className="popular-item-rank">
                  {index + 1}
                </div>

                <div className="popular-item-details">
                  <strong>{item.name}</strong>
                  <span>
                    {item.category} · {item.orders} orders
                  </span>
                </div>
              </div>

              <div className="popular-item-performance">
                <strong>
                  ₹{Number(item.revenue).toLocaleString("en-IN")}
                </strong>

                <div className="performance-track">
                  <div
                    className="performance-fill"
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default PopularMenuItems;
