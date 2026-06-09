import db from "../db.server";

export const action = async ({ request }) => {
    const body = await request.json();

    const shop = request.headers.get("x-shopify-shop-domain");

    const settings = await db.appSetting.findUnique({
        where: {
            shop,
        },
    });

    if (!settings?.trackThemes) {
        return new Response("Themes tracking disabled");
    }

    await db.storeChange.create({
        data: {
            shop,
            topic: "themes/publish",
            itemType: "Theme",
            itemName: body.name || "Theme Published",
            changeType: "published",
            author: "Shopify Admin",
            details: "Theme published from webhook",
        },
    });

    console.log("Theme is published");

    return new Response("OK");
};