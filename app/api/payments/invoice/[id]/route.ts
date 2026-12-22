import { format } from "date-fns";
import { NextResponse } from "next/server";

import { getAndSyncUser } from "@/lib/core/auth";
import { db } from "@/lib/core/db";
import { generateInvoicePDF } from "@/lib/pdf";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const transaction = await db.paymentTransaction.findFirst({
      where: { id, userId: user.userId },
    });
    if (!transaction) {
      return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    }
    if (
      transaction.kind !== "wallet_topup" ||
      transaction.paymentStatus !== "paid" ||
      transaction.grantedKind !== "wallet_topup" ||
      !transaction.amountBdt
    ) {
      return NextResponse.json(
        { error: "Receipt is available only for verified Wallet top-ups." },
        { status: 400 }
      );
    }

    const receiptNumber =
      transaction.invoiceNumber ??
      `WAL-${format(new Date(transaction.createdAt), "yyyyMM")}-${transaction.id
        .slice(-6)
        .toUpperCase()}`;
    const pdfBuffer = await generateInvoicePDF({
      invoiceNumber: receiptNumber,
      date: format(new Date(transaction.completedAt ?? transaction.createdAt), "dd MMM yyyy, HH:mm"),
      userName: user.name || user.email || "Customer",
      userEmail: user.email || "",
      planName: "Wallet top-up",
      amount: transaction.amountBdt.toNumber(),
      currency: "BDT",
      gateway: "EPS",
      transactionId: transaction.sessionId,
      status: "paid",
    });

    return new Response(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="chatsfly-wallet-receipt-${receiptNumber}.pdf"`,
        "Content-Length": String(pdfBuffer.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[WALLET_TOPUP_RECEIPT_GET]", error);
    return NextResponse.json(
      { error: "Wallet receipt could not be generated." },
      { status: 500 }
    );
  }
}
