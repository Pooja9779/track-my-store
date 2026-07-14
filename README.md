# Track My Store

Track My Store is a Shopify app built with **Remix** and **Shopify Polaris** that monitors changes occurring in a Shopify store using **Shopify Webhooks**. The app automatically detects events such as product updates and theme changes, then displays them in a centralized dashboard within the Shopify Admin.

## Features

- Detects product creation, updates, and deletion
- Monitors theme-related events
- Uses Shopify Webhooks for real-time event detection
- Displays detected changes in an easy-to-use admin dashboard
- Embedded Shopify Admin app
- Secure Shopify Admin API integration
- Built with Remix, TypeScript, and Shopify Polaris

## How It Works

1. Install the app on a Shopify store.
2. The app registers Shopify Webhooks for supported events.
3. When a merchant updates a product or modifies the store's theme, Shopify sends a webhook to the app.
4. The app processes the webhook, stores the event details, and displays them in the dashboard.
5. Merchants can view recent store activity directly from the app.

## Tech Stack

- Remix
- TypeScript
- Node.js
- Shopify Polaris
- Shopify App Bridge
- Shopify Admin API
- Shopify Webhooks
- Prisma (if used)
- SQLite/PostgreSQL (depending on your database)

## Use Cases

- Track product changes made by merchants.
- Monitor theme modifications.
- Maintain a history of important store events.
- Provide better visibility into store activity from a single dashboard.
