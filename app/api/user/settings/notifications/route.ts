import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getAndSyncUser } from "@/lib/core/auth";

const DEFAULT_SETTINGS = {
  usage_alerts_email: true,
  usage_alerts_app: true,
  wallet_low_balance_email: true,
  wallet_low_balance_app: true,
  billing_email: true,
  billing_app: true,
  security_email: true,
  security_app: true,
  product_email: true,
  product_app: true,
};

const SettingsSchema = z.object({
  usage_alerts_email: z.boolean().optional(),
  usage_alerts_app: z.boolean().optional(),
  wallet_low_balance_email: z.boolean().optional(),
  wallet_low_balance_app: z.boolean().optional(),
  billing_email: z.boolean().optional(),
  billing_app: z.boolean().optional(),
  security_email: z.boolean().optional(),
  security_app: z.boolean().optional(),
  product_email: z.boolean().optional(),
  product_app: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

function isJsonObject(value: Prisma.JsonValue | null): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSavedSettings(value: Prisma.JsonValue | null): Prisma.JsonObject {
  return isJsonObject(value) ? value : {};
}

function getSettings(value: Prisma.JsonValue | null): Record<keyof typeof DEFAULT_SETTINGS, boolean> {
  const saved = getSavedSettings(value);
  const get = (key: keyof typeof DEFAULT_SETTINGS) =>
    typeof saved[key] === "boolean" ? saved[key] : DEFAULT_SETTINGS[key];

  return {
    usage_alerts_email: get("usage_alerts_email"),
    usage_alerts_app: get("usage_alerts_app"),
    wallet_low_balance_email: get("wallet_low_balance_email"),
    wallet_low_balance_app: get("wallet_low_balance_app"),
    billing_email: get("billing_email"),
    billing_app: get("billing_app"),
    security_email: get("security_email"),
    security_app: get("security_app"),
    product_email: get("product_email"),
    product_app: get("product_app"),
  };
}

export async function GET() {
  try {
    const user = await getAndSyncUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userData = await db.user.findUnique({
      where: { userId: user.userId },
      select: { notificationSettings: true },
    });

    if (!userData) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({
      ...getSavedSettings(userData.notificationSettings),
      ...getSettings(userData.notificationSettings),
    });
  } catch (error) {
    console.error("[NOTIFICATIONS_GET]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await getAndSyncUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    const parsed = SettingsSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid notification settings." }, { status: 400 });
    }

    const userData = await db.user.findUnique({
      where: { userId: user.userId },
      select: { notificationSettings: true },
    });

    if (!userData) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    const newSettings = {
      ...getSavedSettings(userData.notificationSettings),
      ...getSettings(userData.notificationSettings),
      ...parsed.data,
    };

    await db.user.update({
      where: { userId: user.userId },
      data: {
        notificationSettings: newSettings,
      },
    });

    return NextResponse.json(newSettings);
  } catch (error) {
    console.error("[NOTIFICATIONS_PATCH]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
