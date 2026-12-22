import { describe, expect, it } from "vitest";

import { MailTemplates } from "@/lib/services/mail";

describe("Wallet email templates", () => {
  it("renders escaped top-up receipt details in the selected language", () => {
    const english = MailTemplates.walletTopUpReceipt({
      name: "<Merchant>",
      amountBdt: "100.00",
      reference: "<eps-ref>",
      language: "en",
    });

    expect(english).toContain("&lt;Merchant&gt;");
    expect(english).toContain("BDT 100.00");
    expect(english).toContain("&lt;eps-ref&gt;");
    expect(english).toContain("Wallet top-up successful");
  });

  it("localizes low-balance and refund status messages", () => {
    const bengaliAlert = MailTemplates.walletLowBalance({
      name: "Merchant",
      balanceBdt: "25.00",
      language: "bn",
      topUpUrl: "https://app.example.test/dashboard/payment",
    });
    const bengaliRefund = MailTemplates.walletRefundUpdate({
      name: "Merchant",
      amountBdt: "25.00",
      status: "failed",
      language: "bn",
    });

    expect(bengaliAlert).toContain("আপনার Wallet balance কম");
    expect(bengaliAlert).toContain("https://app.example.test/dashboard/payment");
    expect(bengaliRefund).toContain("Refund সম্পন্ন হয়নি");
    expect(bengaliRefund).toContain("BDT 25.00");
  });
});
