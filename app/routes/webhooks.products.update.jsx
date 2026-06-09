import db from "../db.server";

export const action = async ({ request }) => {
    const body = await request.json();

    const shop = request.headers.get("x-shopify-shop-domain");

    const settings = await db.appSetting.findUnique({
        where: {
            shop,
        },
    });

    if (!settings?.trackProducts) {
        return new Response("Product tracking disabled");
    }

    await db.storeChange.create({
        data: {
            shop,
            topic: "products/update",
            itemType: "Product",
            itemName: body.title || "Unknown Product",
            changeType: "updated",
            author: "Shopify Admin",
            details: "Product updated from webhook",
        },
    });

    console.log("product is saved");

    return new Response("OK");
};