import { useLoaderData, useNavigate, useSubmit } from "react-router";
import { useState, useEffect } from "react";
import crypto from "crypto";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import dashboardStyles from "../dashboard.css?url";

export const links = () => [{ rel: "stylesheet", href: dashboardStyles }];


export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const filter = url.searchParams.get("filter") || "7d";

  // calender code 




  // ─── LIVE SYNC: Poll Shopify Admin API for recent events ───
  // This catches product/theme/settings changes even if webhooks fail
  try {
    const eventsResponse = await admin.rest.get({
      path: "events.json",
      query: { limit: 50 },
    });

    const eventsData = eventsResponse?.body?.events || [];

    for (const event of eventsData) {
      // product debuging here 
      console.log("EVENT:", {
        subject_type: event.subject_type,
        verb: event.verb,
        arguments: event.arguments,
        message: event.message
      });
      // Build a unique key from Shopify event id to avoid duplicates
      const eventIdStr = `shopify-event-${event.id}`;

      // Check if we already logged this event
      const exists = await db.storeChange.findFirst({
        where: { id: eventIdStr },
      });
      if (exists) continue;

      // Determine item type and details from the event
      let itemType = "Setting";
      let itemName = event.message || "Store Settings";
      let changeType = event.verb || "updated";
      let author = event.author || "Store Admin";

      const subjectType = (event.subject_type || "").toLowerCase();

      if (subjectType === "product") {
        itemType = "Product";
        itemName = event.arguments?.[0] || `Product #${event.subject_id}`;
        if (event.verb === "create") changeType = "created";
        else if (event.verb === "destroy") changeType = "deleted";
        else changeType = "updated";
      } else if (subjectType === "article" || subjectType === "page" || subjectType === "blog") {
        itemType = "Setting";
        itemName = event.arguments?.[0] || `${subjectType} #${event.subject_id}`;
        changeType = event.verb || "updated";
      } else if (subjectType === "theme") {
        itemType = "Theme";
        itemName = event.arguments?.[0] || `Theme #${event.subject_id}`;
        changeType = event.verb || "updated";
      } else if (subjectType === "collection") {
        itemType = "Product";
        itemName = event.arguments?.[0] || `Collection #${event.subject_id}`;
        changeType = event.verb || "updated";
      } else {
        // Any other type (order, comment, etc.) — log as Setting
        itemType = "Setting";
        itemName = event.arguments?.[0] || event.message || "Store Settings";
        changeType = event.verb || "updated";
      }

      // Clean up author
      if (author && author.includes("<")) {
        author = author.split("<")[0].trim();
      }

      // Insert with the Shopify event id as our record id (prevents duplicates)
      try {
        await db.storeChange.create({
          data: {
            id: eventIdStr,
            shop,
            topic: `${subjectType}s/${changeType}`,
            itemType,
            itemName,
            changeType,
            author,
            details: event.message || "",
            createdAt: new Date(event.created_at),
          },
        });
      } catch (insertErr) {
        // Skip duplicate key errors silently
      }
    }
  } catch (syncError) {
    console.warn("Could not sync events from Shopify API:", syncError.message);
  }
  // ─── END LIVE SYNC ───

  // get initial acvtivity of theme 
  // GET ACTIVE THEME



  const themesResponse = await admin.graphql(`
  {
    themes(first: 20) {
      edges {
        node {
          id
          name
          role
        }
      }
    }
  }
  `);
  // const themes = themesResponse?.body?.themes || [];

  const themesData = await themesResponse.json();

  const themes =
    themesData.data.themes.edges.map(
      edge => edge.node
    );

  const activeTheme = themes.find(
    (theme) => theme.role === "MAIN"
  );
  console.log(activeTheme);



  const assetResponse = await admin.graphql(`
  query {
    theme(id: "${activeTheme.id}") {
      files(first: 1, filenames:["config/settings_data.json"]) {
        nodes {
          filename
          body {
            ... on OnlineStoreThemeFileBodyText {
              content
            }
          }
        }
      }
    }
  }
  `);

  const assetData = await assetResponse.json();

  const settingsData =
    assetData?.data?.theme?.files?.nodes?.[0]?.body?.content || "";

  const currentHash = crypto
    .createHash("sha256")
    .update(settingsData)
    .digest("hex");

  const lastSnapshot = await db.themeSnapshot.findFirst({
    where: {
      shop,
      themeId: String(activeTheme.id),
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  if (!lastSnapshot || lastSnapshot.hash !== currentHash) {

    console.log("Theme change detected");

    await db.themeSnapshot.create({
      data: {
        shop,
        themeId: String(activeTheme.id),
        hash: currentHash,
      },
    });

    await db.storeChange.create({
      data: {
        shop,
        topic: "theme/customizer",
        itemType: "Theme",
        itemName: activeTheme.name,
        changeType: "updated",
        author: "Theme Customizer",
        details: "Theme settings changed",
      },
    });
  }

  // added calender code here 
  const filters = url.searchParams.get("filter") || "7d";

  const nows = new Date();

  let startDate = new Date();

  if (filters === "today") {
    startDate.setHours(0, 0, 0, 0);
  } else if (filters === "7d") {
    startDate.setDate(nows.getDate() - 6);
  } else if (filters === "30d") {
    startDate.setDate(nows.getDate() - 29);
  }

  const allChanges = await db.storeChange.findMany({
    where: {
      shop,
      createdAt: {
        gte: startDate,
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });



  const totalCount = allChanges.length;
  const productCount = allChanges.filter(
    item => item.itemType === "Product"
  ).length;

  const themeCount = allChanges.filter(
    item => item.itemType === "Theme"
  ).length;

  const settingCount = allChanges.filter(
    item => item.itemType === "Setting"
  ).length;

  // Compile Latest 5 Activities
  const recentActivities = allChanges.slice(0, 5).map(c => {
    // Format timestamp
    const diffMs = new Date().getTime() - new Date(c.createdAt).getTime();
    const diffMins = Math.floor(diffMs / (60 * 1000));
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    let timeAgo = "Just now";
    if (diffDays > 0) {
      timeAgo = `${diffDays}d ago`;
    } else if (diffHours > 0) {
      timeAgo = `${diffHours}h ago`;
    } else if (diffMins > 0) {
      timeAgo = `${diffMins}m ago`;
    }

    return {
      id: c.id,
      itemType: c.itemType,
      changeType: c.changeType,
      itemName: c.itemName,
      author: c.author,
      timeAgo,
      details: c.details
    };
  });

  // Compute Trend Line over the last 7 days
  // Let's count changes per day for the last 7 days
  const now = new Date();
  const dailyCounts = [];
  const dayNames = [];

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    dayNames.push(dateStr);

    // Count changes on this day
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
    const endOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);

    const countOnDay = allChanges.filter(c => {
      const cDate = new Date(c.createdAt);
      return cDate >= startOfDay && cDate <= endOfDay;
    }).length;

    dailyCounts.push(countOnDay);
  }

  // Aggregate Top Changed Items
  const itemCounts = {};
  for (const c of allChanges) {
    // Clean up generic updates to keep dashboard tidy
    if (c.itemName === "Generic Product Update" || c.itemName === "theme.liquid" || c.itemName === "Checkout settings") {
      continue;
    }
    const key = `${c.itemType}:${c.itemName}`;
    if (!itemCounts[key]) {
      itemCounts[key] = {
        itemName: c.itemName,
        itemType: c.itemType,
        count: 0
      };
    }
    itemCounts[key].count++;
  }

  const allTopChangedItems = Object.values(itemCounts)
    .sort((a, b) => b.count - a.count);

  const allrecentChanges = recentActivities;

  const topChangedItems = allTopChangedItems.slice(0, 5);
  const recentChanges = recentActivities.slice(0, 5);

  return {
    shop,
    filter,
    stats: {
      total: totalCount,
      products: productCount,
      themes: themeCount,
      settings: settingCount
    },
    recentActivities,
    chartData: {
      counts: dailyCounts,
      labels: dayNames
    },
    topChangedItems,
    allTopChangedItems,
    recentChanges,
    allrecentChanges
  };
};

export default function Index() {
  const {
    shop,
    filter,
    stats,
    recentActivities,
    chartData,
    topChangedItems,
    allTopChangedItems,
    allrecentChanges } = useLoaderData();

  const getDateRangeLabel = () => {
    const today = new Date();

    if (filter === "today") {
      return `📅 ${today.toLocaleDateString()}`;
    }

    if (filter === "7d") {
      const start = new Date();
      start.setDate(today.getDate() - 6);

      return `📅 ${start.toLocaleDateString()} - ${today.toLocaleDateString()}`;
    }

    if (filter === "30d") {
      const start = new Date();
      start.setDate(today.getDate() - 29);

      return `📅 ${start.toLocaleDateString()} - ${today.toLocaleDateString()}`;
    }

    return "📅 Select Range";
  };

  // add here view all button popupop hook 
  const [showTopItemsModal, setShowTopItemsModal] = useState(false);
  const [showrecentItemsModal, setshowrecentItemsModal] = useState(false);
  const navigate = useNavigate();
  const submit = useSubmit();

  // for dark mode 
  const [darkMode, setDarkMode] = useState(false);

  // Helper to handle date range filter changes
  const handleFilterChange = (event) => {
    const newFilter = event.target.value;
    submit({ filter: newFilter }, { method: "get" });
  };

  // SVG Chart Bezier Curve Calculations
  const renderSvgChart = () => {
    const counts = chartData.counts;
    const maxVal = Math.max(...counts, 10); // avoid divide by zero, scale gracefully
    const height = 150;
    const width = 450;
    const paddingLeft = 35;
    const paddingRight = 15;
    const paddingTop = 15;
    const paddingBottom = 25;

    const chartWidth = width - paddingLeft - paddingRight;
    const chartHeight = height - paddingTop - paddingBottom;

    // 

    // Calculate (x, y) coordinates for each of the 7 data points
    const points = counts.map((count, index) => {
      const x = paddingLeft + (index / 6) * chartWidth;
      const y = paddingTop + chartHeight - (count / maxVal) * chartHeight;
      return { x, y };
    });

    // Generate smooth cubic bezier curve path
    let pathD = "";
    if (points.length > 0) {
      pathD = `M ${points[0].x} ${points[0].y}`;
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i];
        const p1 = points[i + 1];
        // Control points
        const cp1x = p0.x + (p1.x - p0.x) / 3;
        const cp1y = p0.y;
        const cp2x = p0.x + 2 * (p1.x - p0.x) / 3;
        const cp2y = p1.y;
        pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
      }
    }

    // Generate gradient area path closing the curve
    const areaD = pathD
      ? `${pathD} L ${points[points.length - 1].x} ${height - paddingBottom} L ${points[0].x} ${height - paddingBottom} Z`
      : "";
    return (
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" className="chart-svg">
        <defs>
          <linearGradient id="chart-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand-purple)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--brand-purple)" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Y Axis Grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
          const y = paddingTop + ratio * chartHeight;
          const gridVal = Math.round(maxVal - ratio * maxVal);
          return (
            <g key={i}>
              <line
                x1={paddingLeft}
                y1={y}
                x2={width - paddingRight}
                y2={y}
                className="chart-grid-line"
              />
              <text
                x={paddingLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="chart-axis-text"
              >
                {gridVal}
              </text>
            </g>
          );
        })}

        {/* Area fill under curve */}
        {areaD && <path d={areaD} className="chart-area-path" />}

        {/* Line Curve */}
        {pathD && <path d={pathD} className="chart-line-path" />}

        {/* Interaction dots & Tooltip hover trigger */}
        {points.map((pt, i) => (
          <circle
            key={i}
            cx={pt.x}
            cy={pt.y}
            r="4.5"
            className="chart-dot"
          >
            <title>{`Day: ${chartData.labels[i]}, Changes: ${counts[i]}`}</title>
          </circle>
        ))}

        {/* X Axis Labels */}
        {points.map((pt, i) => (
          <text
            key={i}
            x={pt.x}
            y={height - 6}
            textAnchor="middle"
            className="chart-axis-text"
          >
            {chartData.labels[i]}
          </text>
        ))}
      </svg>
    );
  };

  return (
    <div className={`dashboard-wrapper ${darkMode ? "dark-mode" : ""}`}>
      {/* Header Panel */}
      <div className="dashboard-header">
        <div className="dashboard-brand">
          <div className="brand-icon">👁</div>
          <h1>Who Changed My Store</h1>
        </div>
        <div className="header-actions">
          {/* dark mode button */}
          <button
            className="dark-mode-btn"
            onClick={() => setDarkMode(!darkMode)}
          >
            {darkMode ? "☀️" : "🌙"}
          </button>
          <button
            className="btn-secondary"
            onClick={() => navigate("/app/settings")}
          >
            ⚙ Settings
          </button>
          <button className="btn-secondary btn-icon-only">•••</button>
        </div>
      </div>

      {/* Welcome Banner */}
      <div className="welcome-panel">
        <div className="welcome-info">
          <h3>Welcome back, {shop.split(".")[0]} 👋</h3>
          <p>Here's what happened in your store.</p>
        </div>
        <div>
          <select
            className="date-filter-select"
            value={filter}
            onChange={handleFilterChange}
          >
            <option value="today">
              📅 Today
            </option>

            <option value="7d">
              📅 Last 7 Days
            </option>

            <option value="30d">
              📅 Last 30 Days
            </option>
            <div
              style={{
                marginTop: "8px",
                fontSize: "13px",
                color: "#666",
                textAlign: "right"
              }}
            >
              {getDateRangeLabel()}
            </div>
          </select>
        </div>
      </div>

      {/* Stats Cards Grid */}
      <div className="stat-cards-grid">
        {/* Card 1: Total */}
        <div className="stat-card total-changes">
          <div className="stat-icon">📈</div>
          <div className="stat-content">
            <div className="stat-label">Total Changes</div>
            <div className="stat-value">{stats.total}</div>
            <div className="stat-trend up">
              ↑ 23% <span className="stat-trend-meta">vs last 7 days</span>
            </div>
          </div>
        </div>

        {/* Card 2: Products */}
        <div className="stat-card product-changes">
          <div className="stat-icon">📦</div>
          <div className="stat-content">
            <div className="stat-label">Product Changes</div>
            <div className="stat-value">{stats.products}</div>
            {/* <div className="stat-value">
              {console.log(stats.products)}
              {console.log("debug product")}
              {stats.products}
            </div> */}

            <div className="stat-trend up">
              ↑ 18% <span className="stat-trend-meta">vs last 7 days</span>
            </div>
          </div>
        </div>

        {/* Card 3: Themes */}
        <div className="stat-card theme-changes">
          <div className="stat-icon">🖌️</div>
          <div className="stat-content">
            <div className="stat-label">Theme Changes</div>
            <div className="stat-value">{stats.themes}</div>
            <div className="stat-trend up">
              ↑ 12% <span className="stat-trend-meta">vs last 7 days</span>
            </div>
          </div>
        </div>

        {/* Card 4: Settings */}
        <div className="stat-card setting-changes">
          <div className="stat-icon">⚙️</div>
          <div className="stat-content">
            <div className="stat-label">Settings Changes</div>
            <div className="stat-value">{stats.settings}</div>
            <div className="stat-trend up">
              ↑ 31% <span className="stat-trend-meta">vs last 7 days</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid Layout: Activities (Left), Charts & Top Items (Right) */}
      <div className="dashboard-layout-grid">
        {/* Left Side: Recent Activity */}
        <div className="dashboard-card">
          <div className="card-header">
            <h3>Recent Activity</h3>
            {/* <button className="btn-secondary" style={{ padding: "6px 12px", fontSize: "12px" }}>View all</button> */}
            <button
              className="btn-secondary"
              style={{ padding: "6px 12px", fontSize: "12px" }}
              onClick={() => setshowrecentItemsModal(true)}>
              View all
            </button>
          </div>

          <div className="card-body">
            {recentActivities.length === 0 ? (
              <div style={{
                textAlign: "center",
                padding: "40px 20px",
                color: "var(--text-muted)",
                fontFamily: "var(--font-body)",
              }}>
                <span style={{ fontSize: "36px", display: "block", marginBottom: "12px" }}>📭</span>
                <strong>No activities logged yet!</strong>
                <p style={{ fontSize: "13px", marginTop: "4px", marginBottom: "18px" }}>
                  Real-time Shopify webhooks will appear here when products, themes or settings change.
                </p>
                <button
                  className="btn-primary"
                  onClick={() => navigate("/app/settings")}
                >
                  ⚡ Populate Demo Data in Settings
                </button>
              </div>
            ) : (
              <div className="activity-list">
                {recentActivities.map((act) => {
                  let actClass = "product";
                  let actIcon = "📦";

                  if (act.itemType === "Theme") {
                    actClass = "theme";
                    actIcon = "🖌️";
                  } else if (act.itemType === "Setting") {
                    actClass = "setting";
                    actIcon = "⚙️";
                  } else if (act.itemType === "Image") {
                    actClass = "image";
                    actIcon = "🖼️";
                  }

                  return (
                    <div key={act.id} className={`activity-item ${actClass}`}>
                      <div className="activity-icon-container">
                        {actIcon}
                      </div>
                      <div className="activity-details">
                        <div className="activity-title">
                          {act.itemType === "Image" ? "Product image changed" :
                            act.itemType === "Theme" ? "Theme file edited" :
                              act.itemType === "Setting" ? "Store setting updated" :
                                act.changeType === "created" ? "Product created" : "Product updated"}
                        </div>
                        <div className="activity-subtitle">
                          <strong>{act.itemName}</strong> &nbsp;by <span className="activity-subtitle-name">{act.author}</span>
                        </div>
                      </div>
                      <div className="activity-meta">
                        <div className="activity-time">{act.timeAgo}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card-footer">
            Showing latest {recentActivities.length} activities
          </div>
        </div>

        {/* Right Side: Charts & Top Changed Items */}
        <div>
          {/* Changes Over Time Chart */}
          <div className="dashboard-card">
            <div className="card-header">
              <h3>Changes Over Time</h3>
            </div>
            <div className="card-body" style={{ paddingBottom: "10px" }}>
              {renderSvgChart()}
            </div>
          </div>

          {/* Top Changed Items */}
          <div className="dashboard-card">
            <div className="card-header">
              <h3>Top Changed Items</h3>
              {/* <button className="btn-secondary" style={{ padding: "6px 12px", fontSize: "12px" }}>View all</button> */}

              <button
                className="btn-secondary"
                style={{ padding: "6px 12px", fontSize: "12px" }}
                onClick={() => setShowTopItemsModal(true)}>
                View all
              </button>
            </div>
            <div className="card-body">
              {topChangedItems.length === 0 ? (
                <div style={{ textAlign: "center", color: "var(--text-muted)", fontSize: "13px", padding: "16px 0" }}>
                  Populate demo logs to see changed rankings!
                </div>
              ) : (
                <div className="top-changed-list">
                  {topChangedItems.map((item, i) => {
                    let itemClass = "product";
                    let itemIcon = "📦";

                    if (item.itemType === "Theme") {
                      itemClass = "theme";
                      itemIcon = "‹/›";
                    } else if (item.itemType === "Setting") {
                      itemClass = "setting";
                      itemIcon = "⚙️";
                    } else if (item.itemType === "Image") {
                      itemClass = "image";
                      itemIcon = "🖼️";
                    }

                    return (
                      <div key={i} className={`top-item ${itemClass}`}>
                        <div className="top-item-info">
                          <div className="top-item-icon">
                            {itemIcon}
                          </div>
                          <span className="top-item-name">{item.itemName}</span>
                        </div>
                        <span className="top-item-count">{item.count} changes</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* add view all button popup functionality here  */}
      {showTopItemsModal && (
        <div className="custom-modal-overlay">
          <div className="custom-modal">
            <div className="custom-modal-header">
              <h2>All Changed Items</h2>
              <button
                className="close-modal-btn"
                onClick={() => setShowTopItemsModal(false)}
              >
                ✕
              </button>
            </div>
            <div className="custom-modal-body">
              {allTopChangedItems.map((item, i) => {
                let itemIcon = "📦";
                if (item.itemType === "Theme") {
                  itemIcon = "🎨";
                } else if (item.itemType === "Setting") {
                  itemIcon = "⚙️";
                }
                return (
                  <div key={i} className="modal-item-card">
                    <div className="modal-item-left">
                      <div className="modal-item-icon">
                        {itemIcon}
                      </div>
                      <div>
                        <div className="modal-item-name">
                          {item.itemName}
                        </div>
                        <div className="modal-item-type">
                          {item.itemType}
                        </div>
                      </div>
                    </div>
                    <div className="modal-item-count">
                      {item.count} changes
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* recent activity settings  */}

      {showrecentItemsModal && (
        <div className="custom-modal-overlay">

          <div className="custom-modal">

            <div className="custom-modal-header">
              <h2>All Recent Changed Items</h2>

              <button
                className="close-modal-btn"
                onClick={() => setshowrecentItemsModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="custom-modal-body">
              {allrecentChanges.map((item, i) => {
                let itemIcon = "📦";
                if (item.itemType === "Theme") {
                  itemIcon = "🎨";
                } else if (item.itemType === "Setting") {
                  itemIcon = "⚙️";
                }
                return (
                  <div key={i} className="modal-item-card">
                    <div className="modal-item-left">
                      <div className="modal-item-icon">
                        {itemIcon}
                      </div>
                      <div>
                        <div className="modal-item-name">
                          {item.itemName}
                        </div>
                        <div className="modal-item-type">
                          {item.details}
                        </div>
                      </div>
                    </div>
                    <div className="modal-item-count">
                      {item.author}
                    </div>
                  </div>
                );
              })}
            </div>

          </div>

        </div>
      )}
    </div>
  );
}