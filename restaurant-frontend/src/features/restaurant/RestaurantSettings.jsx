
import { useEffect, useState } from "react";
import restaurantService from "./restaurantService";
import "./RestaurantSettings.css";

function RestaurantSettings() {
  const [settings, setSettings] = useState(null);

  const [formData, setFormData] = useState({
    upiId: "",
    upiPayeeName: "",
    upiEnabled: false,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const loadSettings = async () => {
      try {
        setLoading(true);
        setError("");

        const response = await restaurantService.getSettings();

        setSettings(response.data);

        setFormData({
          upiId: response.data.upiId || "",
          upiPayeeName: response.data.upiPayeeName || "",
          upiEnabled: response.data.upiEnabled,
        });
      } catch (err) {
        setError(
          err.response?.data?.message ||
            "Unable to load restaurant settings."
        );
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: type === "checkbox" ? checked : value,
    }));

    setError("");
    setSuccess("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    try {
      setSaving(true);

      const response = await restaurantService.updateUpiSettings({
        upiId: formData.upiId.trim(),
        upiPayeeName: formData.upiPayeeName.trim(),
        upiEnabled: formData.upiEnabled,
      });

      setSettings(response.data);

      setFormData({
        upiId: response.data.upiId || "",
        upiPayeeName: response.data.upiPayeeName || "",
        upiEnabled: response.data.upiEnabled,
      });

      setSuccess("UPI settings saved successfully.");
    } catch (err) {
      const validationErrors = err.response?.data?.errors;

      setError(
        validationErrors?.map((item) => item.message).join(" ") ||
          err.response?.data?.message ||
          "Unable to save UPI settings."
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="restaurant-settings-page">
        <div className="settings-loading">
          Loading restaurant settings...
        </div>
      </div>
    );
  }

  if (!settings && error) {
    return (
      <div className="restaurant-settings-page">
        <div className="settings-alert settings-alert-error">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="restaurant-settings-page">
      <div className="settings-page-header">
        <div>
          <span className="settings-eyebrow">PREFERENCES</span>
          <h1>Restaurant Settings</h1>
          <p>
            Manage your restaurant information and payment configuration.
          </p>
        </div>
      </div>

      <section className="settings-card">
        <div className="settings-card-header">
          <div>
            <h2>Restaurant Information</h2>
            <p>Your restaurant's basic configuration.</p>
          </div>
        </div>

        <div className="settings-info-grid">
          <div className="settings-info-item">
            <span>Restaurant Name</span>
            <strong>{settings.name}</strong>
          </div>

          <div className="settings-info-item">
            <span>Currency</span>
            <strong>{settings.currency}</strong>
          </div>

          <div className="settings-info-item">
            <span>Timezone</span>
            <strong>{settings.timezone}</strong>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <div className="settings-card-header">
          <div>
            <h2>UPI Payment Configuration</h2>
            <p>
              Configure the UPI account where your restaurant receives
              customer payments.
            </p>
          </div>

          <span
            className={`settings-status ${
              formData.upiEnabled ? "enabled" : "disabled"
            }`}
          >
            {formData.upiEnabled ? "Enabled" : "Disabled"}
          </span>
        </div>

        {error && (
          <div className="settings-alert settings-alert-error">
            {error}
          </div>
        )}

        {success && (
          <div className="settings-alert settings-alert-success">
            {success}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="settings-form-group">
            <label htmlFor="upiId">UPI ID</label>
            <input
              id="upiId"
              name="upiId"
              type="text"
              value={formData.upiId}
              onChange={handleChange}
              placeholder="yourname@okaxis"
              maxLength={255}
              required
            />
            <small>
              Enter your restaurant's registered UPI ID.
            </small>
          </div>

          <div className="settings-form-group">
            <label htmlFor="upiPayeeName">UPI Payee Name</label>
            <input
              id="upiPayeeName"
              name="upiPayeeName"
              type="text"
              value={formData.upiPayeeName}
              onChange={handleChange}
              placeholder="Royal Restaurant"
              minLength={2}
              maxLength={100}
              required
            />
            <small>
              This name will be displayed to customers when they scan
              the payment QR code.
            </small>
          </div>

          <div className="settings-toggle-row">
            <div>
              <strong>Enable UPI Payments</strong>
              <p>
                Allow customers to pay their bills using UPI QR codes.
              </p>
            </div>

            <label className="settings-switch">
              <input
                type="checkbox"
                name="upiEnabled"
                checked={formData.upiEnabled}
                onChange={handleChange}
              />
              <span className="settings-switch-slider" />
            </label>
          </div>

          <div className="settings-form-actions">
            <button
              type="submit"
              className="settings-save-button"
              disabled={saving}
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default RestaurantSettings;
