import { NextResponse } from "next/server";

import { db } from "@/lib/core/db";
import { requireAdminApi } from "@/lib/core/admin-auth";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authResult = await requireAdminApi();
    if (authResult instanceof NextResponse) return authResult;

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "Workspace ID is required" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    if (!body || typeof body !== "object" || !("action" in body)) {
      return NextResponse.json({ error: "Action is required" }, { status: 400 });
    }
    const action = body.action;
    if (action !== "update_status") {
      return NextResponse.json(
        { error: "Legacy plan, credit, and invoice actions are retired. Use Wallet Billing." },
        { status: 410 },
      );
    }

    const workspace = await db.workspace.findFirst({
      where: { OR: [{ id }, { workspaceId: id }] },
      select: { id: true },
    });
    if (!workspace) return NextResponse.json({ error: "Workspace not found" }, { status: 404 });

    if (!("status" in body) || !["active", "warning", "suspended"].includes(String(body.status))) {
      return NextResponse.json({ error: "Invalid status value" }, { status: 400 });
    }
    const status = String(body.status);
    await db.workspace.update({ where: { id: workspace.id }, data: { status } });

    return NextResponse.json({
      success: true,
      message: `Workspace status updated to ${status}`,
      status,
    });
  } catch (error) {
    console.error("[ADMIN_WORKSPACE_ACTION_POST]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
