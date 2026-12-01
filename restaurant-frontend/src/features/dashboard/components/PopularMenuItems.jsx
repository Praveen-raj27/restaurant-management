
import { useCallback, useEffect, useState } from "react";
import orderService from "../../orders/orderService";

function PopularMenuItems() {
  const [popularItems, setPopularItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchPopularItems = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await orderService.getPopularMenuItems();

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
  }, []);

  useEffect(() => {
    fetchPopularItems();
  }, [fetchPopularItems]);

  return (
    <div className="popular-items-card">
      <div className="section-card-header">
        <div>
          <h3>Popular Menu Items</h3>
          <p>Best-performing dishes this week</p>
        </div>
      </div>

      {loading ? (
        <div className="popular-items-message popular-items-loading">
          <span className="popular-items-spinner" />
          <span>Loading popular items...</span>
        </div>
      ) : error ? (
        <div className="popular-items-message popular-items-error">
          {error}
        </div>
      ) : popularItems.length === 0 ? (
        <div className="popular-items-message">
          No orders found for this week.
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
