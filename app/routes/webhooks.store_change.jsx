import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop, topic, payload, admin } = await authenticate.webhook(request);

  console.log(`Received Webhook: ${topic} for ${shop}`);

  let itemType = "Setting";
  let itemName = "Store Settings";
  let changeType = "updated";
  let author = "Store Admin";
  let details = "";

  try {
    // 1. Parse Event Details based on Webhook Topic
    if (topic.startsWith("products/")) {
      itemType = "Product";
      itemName = payload.title || "Unknown Product";

      if (topic === "products/create") {
        changeType = "created";
        details = `Product "${itemName}" was created. Price: $${payload.variants?.[0]?.price || "0.00"}`;
      } else if (topic === "products/delete") {
        changeType = "deleted";
        details = `Product ID ${payload.id} was deleted from catalog.`;
      } else {
        changeType = "updated";
        details = `Product "${itemName}" details, inventory, or pricing were updated.`;
      }
    } else if (topic.startsWith("themes/")) {
      itemType = "Theme";
      itemName = payload.name || "Main Theme";

      if (topic === "themes/create") {
        changeType = "created";
        details = `Theme "${itemName}" was installed.`;
      } else if (topic === "themes/delete") {
        changeType = "deleted";
        details = `Theme "${itemName}" was removed.`;
      } else if (topic === "themes/publish") {
        changeType = "published";
        details = `Theme "${itemName}" was published and is now active.`;
      } else {
        changeType = "updated";
        // Shopify themes/update fires when a file is edited.
        // We will default details to standard theme update.
        details = `Theme "${itemName}" template or configuration files were edited.`;
      }
    } else if (topic === "shop/update") {
      itemType = "Setting";
      itemName = "Store Settings";
      changeType = "updated";
      details = `Shop settings updated (Name: ${payload.name}, Email: ${payload.email}, Domain: ${payload.domain})`;
    }

    // 2. Try to fetch the specific author/user from Shopify Events API
    if (admin) {
      try {
        const eventsResponse = await admin.rest.get({
          path: "events.json",
          query: { limit: 10 },
        });
        const eventsData = await eventsResponse.json();

        if (eventsData.events && eventsData.events.length > 0) {
          // Attempt to match the event by subject_id (e.g. product id)
          const targetId = payload.id;
          const matchingEvent = eventsData.events.find(
            (e) => String(e.subject_id) === String(targetId)
          );

          if (matchingEvent && matchingEvent.author) {
            author = matchingEvent.author;
          } else {
            // Find recent event of corresponding type and grab author
            const typeEvent = eventsData.events.find(
              (e) => e.verb === (topic.endsWith("/create") ? "create" : "update")
            );
            if (typeEvent && typeEvent.author) {
              author = typeEvent.author;
            } else if (eventsData.events[0].author) {
              author = eventsData.events[0].author;
            }
          }
        }
      } catch (eventError) {
        console.warn("Could not query Event API for author attribution, using fallback:", eventError.message);
      }
    }

    // Cleanup author formatting if it includes email or brackets
    if (author && author.includes("<")) {
      author = author.split("<")[0].trim();
    }
    if (!author) {
      author = "Store Admin";
    }

    // 3. Write record to SQLite database via Prisma
    const savedChange = await db.storeChange.create({
      data: {
        shop,
        topic,
        itemType,
        itemName,
        changeType,
        author,
        details,
      },
    });

    console.log(`Successfully logged store change: ${savedChange.id} [${itemType} - ${changeType}]`);
  } catch (error) {
    console.error(`Error processing store change webhook:`, error);
  }

  return new Response("Webhook logged", { status: 200 });
};
