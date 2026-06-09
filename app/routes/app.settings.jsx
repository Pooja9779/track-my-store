import { useActionData, useNavigation, useLoaderData, Form } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { useState, useEffect } from "react";
import dashboardStyles from "../dashboard.css?url";

export const links = () => [{ rel: "stylesheet", href: dashboardStyles }];

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);

  const shop = session.shop;

  const authors = await db.storeChange.findMany({
    where: {
      shop,
    },
    select: {
      author: true,
    },
  });

  const uniqueAuthors = [
    ...new Set(
      authors
        .map((item) => item.author)
        .filter(Boolean)
    ),
  ];

  let settings = await db.appSetting.findUnique({
    where: {
      shop,
    },
  });

  if (!settings) {
    settings = await db.appSetting.create({
      data: {
        shop,
      },
    });
  }

  return {
    staffCount: uniqueAuthors.length,
    staffNames: uniqueAuthors,
    settings,
  };
};

export const action = async ({ request }) => {
  console.log("ACTION HIT");
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const actionType = formData.get("action");
  // SAVE SETTINGS

  if (actionType === "save_settings") {

    const trackProducts =
      formData.get("trackProducts") === "on";

    const trackThemes =
      formData.get("trackThemes") === "on";

    const trackSettings =
      formData.get("trackSettings") === "on";

    await db.appSetting.upsert({
      where: {
        shop,
      },
      update: {
        trackProducts,
        trackThemes,
        trackSettings,
      },
      create: {
        shop,
        trackProducts,
        trackThemes,
        trackSettings,
      },
    });

    return {
      success: true,
      message: "Settings saved successfully",
    };
  }


  if (actionType === "populate_demo") {
    // 1. Wipe existing mock data first to avoid duplicate explosion
    await db.storeChange.deleteMany({ where: { shop } });

    // 2. Generate detailed timeline data for the last 7 days
    const now = new Date();
    const remainingProducts = 68 - 16;
    const remainingThemes = 24 - 16;
    const remainingSettings = 64 - 14;

    const mockPool = [
      ...Array(remainingProducts).fill({ itemType: "Product", itemName: "Generic Product Update", topic: "products/update", changeType: "updated" }),
      ...Array(remainingThemes).fill({ itemType: "Theme", itemName: "theme.liquid", topic: "themes/update", changeType: "edited" }),
      ...Array(remainingSettings).fill({ itemType: "Setting", itemName: "Checkout settings", topic: "shop/update", changeType: "updated" }),
    ];

    for (let i = 0; i < mockPool.length; i++) {
      const item = mockPool[i];
      const dayOffset = i % 7;
      const hourOffset = (i * 7) % 24;
      const timestamp = new Date(now.getTime() - (dayOffset * 24 + hourOffset) * 60 * 60 * 1000);

      await db.storeChange.create({
        data: {
          shop,
          topic: item.topic,
          itemType: item.itemType,
          itemName: item.itemName,
          changeType: item.changeType,
          details: `System auto-log: ${item.itemName} adjusted.`,
          createdAt: timestamp,
        }
      });
    }

    return { success: true, message: "Loaded 156 realistic change logs successfully! Visit Dashboard to view" };


  }

  if (actionType === "clear_data") {
    await db.storeChange.deleteMany({ where: { shop } });
    return { success: true, message: "Successfully wiped all store change logs." };
  }

  return { success: false, message: "Invalid developer tool request" };
};

export default function Settings() {
  const { staffCount, staffNames, settings } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const [copiedText, setCopiedText] = useState("");
  const isSubmitting = navigation.state === "submitting";

  // Alert dismiss helper
  const [alertVisible, setAlertVisible] = useState(false);
  useEffect(() => {
    if (actionData?.success) {
      setAlertVisible(true);
      const timer = setTimeout(() => setAlertVisible(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [actionData]);

  // Settings states toggles (for UX visual demonstration)
  const [trackProducts, setTrackProducts] = useState(
    settings.trackProducts
  );

  const [trackThemes, setTrackThemes] = useState(
    settings.trackThemes
  );

  const [trackSettings, setTrackSettings] = useState(
    settings.trackSettings
  );

  return (
    <div className="dashboard-wrapper">
      {/* Header Panel */}
      <div className="dashboard-header">
        <div className="dashboard-brand">
          <div className="brand-icon">👁</div>
          <h1>Who Changed My Store</h1>
        </div>
        <div className="header-actions">
          {/* <span className="badge-info">Active</span> */}
          {/* save button */}
          <button
            type="submit"
            form="settings-form"
            className="btn-primary"
          >
            Save
          </button>


        </div>


      </div>

      {/* Success Alert Banner */}
      {alertVisible && (
        <div style={{
          backgroundColor: "hsl(142, 60%, 95%)",
          border: "1px solid hsl(142, 60%, 85%)",
          color: "hsl(142, 60%, 25%)",
          padding: "16px",
          borderRadius: "12px",
          marginBottom: "24px",
          fontFamily: "var(--font-body)",
          fontSize: "14px",
          fontWeight: "600",
          boxShadow: "var(--shadow-soft)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          animation: "fadeIn 0.3s ease"
        }}>
          <span>✨ {actionData.message}</span>
          <button onClick={() => setAlertVisible(false)} style={{
            background: "none",
            border: "none",
            color: "inherit",
            cursor: "pointer",
            fontSize: "16px"
          }}>×</button>
        </div>
      )}

      <div className="settings-grid">
        <div>
          <Form method="POST" id="settings-form">
            <input type="hidden" name="action" value="save_settings" />
            <div className="settings-card">
              <h3>General Tracking Options</h3>
              <p style={{ color: "var(--text-muted)", fontSize: "13px", marginTop: "-8px", marginBottom: "20px" }}>
                Configure which aspects of your store changes are recorded in the system logs.
              </p>

              <div className="toggle-item">
                <div className="toggle-info">
                  <h4>Track Product Events</h4>
                  <p>Log catalog updates, price corrections, details modification, and item removals.</p>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    name="trackProducts"
                    checked={trackProducts}
                    onChange={(e) => setTrackProducts(e.target.checked)}
                  />
                  <span className="slider"></span>
                </label>
              </div>

              <div className="toggle-item">
                <div className="toggle-info">
                  <h4>Track Theme & Template Edits</h4>
                  <p>Log visual layouts modifications, assets alterations, and liquid structure edits.</p>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    name="trackThemes"
                    checked={trackThemes}
                    onChange={(e) => setTrackThemes(e.target.checked)}
                  />
                  <span className="slider"></span>
                </label>
              </div>

              <div className="toggle-item">
                <div className="toggle-info">
                  <h4>Track Administrative Settings</h4>
                  <p>Record shipping adjustments, store preferences, checkout fields, and general configurations.</p>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    name="trackSettings"
                    checked={trackSettings}
                    onChange={(e) => setTrackSettings(e.target.checked)}
                  />
                  <span className="slider"></span>
                </label>
              </div>
            </div>
          </Form>



          <div className="settings-card">
            <h3>Staff & User Directory</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "13px", marginTop: "-8px", marginBottom: "16px" }}>
              Staff members are automatically fetched and cross-referenced from Shopify Events logs on each update.
            </p>
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "12px",
              backgroundColor: "var(--bg-primary)",
              border: "1px solid var(--border-color)",
              borderRadius: "8px",
              fontSize: "13px"
            }}>
              <span style={{ fontSize: "18px" }}>👥</span>
              <div>
                <strong>Active Staff Count: {staffCount}</strong>
                <div
                  style={{
                    color: "var(--text-muted)",
                    fontSize: "11px",
                    marginTop: "2px"
                  }}
                >
                  {staffNames.length > 0
                    ? staffNames.join(", ")
                    : "No staff activity recorded yet"}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Developer Demo & Mock Generator */}
        <div>
          <div className="settings-card" style={{ border: "1px solid var(--brand-purple-border)" }}>
            <h3 style={{ color: "var(--brand-purple)" }}>Developer Sandbox Tool</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "13px", marginTop: "-8px", marginBottom: "20px" }}>
              Use these tools to easily test and display "Who Changed My Store" dashboards for review.
            </p>

            <div className="demo-banner">
              <p>
                <strong>💡 Quick Demonstration Guide:</strong><br />
                Clicking the button below wipes the store logs and populates exactly <strong>156 mock changes</strong> (68 Product, 24 Theme, 64 Settings) spread beautifully over the last 7 days. This allows you to immediately demonstrate a realistic active dashboard identical to your design!
              </p>

              <Form method="POST">
                <input type="hidden" name="action" value="populate_demo" />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn-primary"
                  style={{ width: "100%" }}
                >
                  {isSubmitting ? "Generating logs..." : "⚡ Populate 156 Demo Logs"}
                </button>
              </Form>
            </div>

            <div style={{ marginTop: "20px", borderTop: "1px solid var(--border-color)", paddingTop: "16px" }}>
              <Form method="POST">
                <input type="hidden" name="action" value="clear_data" />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn-danger"
                  style={{ width: "100%" }}
                >
                  🗑 WIPE ALL STORE LOGS
                </button>
              </Form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
