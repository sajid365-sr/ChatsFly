import { createHmac } from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  buildEpsMetadata,
  generateEpsHash,
  getEpsConfig,
  initiateEpsCheckout,
  isEpsAmountMatch,
  isEpsConfigured,
  normalizeEpsStatus,
  verifyEpsTransaction,
} from "./eps";

const credentials = {
  EPS_SANDBOX_USERNAME: "sandbox@example.test",
  EPS_SANDBOX_PASSWORD: "sandbox-password",
  EPS_SANDBOX_MERCHANT_ID: "sandbox-merchant",
  EPS_SANDBOX_STORE_ID: "sandbox-store",
  EPS_SANDBOX_HASH_KEY: "sandbox-hash-key",
  EPS_PRODUCTION_USERNAME: "production@example.test",
  EPS_PRODUCTION_PASSWORD: "production-password",
  EPS_PRODUCTION_MERCHANT_ID: "production-merchant",
  EPS_PRODUCTION_STORE_ID: "production-store",
  EPS_PRODUCTION_HASH_KEY: "production-hash-key",
};

function configureCredentials() {
  for (const [key, value] of Object.entries(credentials)) {
    vi.stubEnv(key, value);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function tokenResponse(token: string): Response {
  return jsonResponse({
    token,
    expireDate: new Date(Date.now() + 30_000).toISOString(),
    errorMessage: null,
    errorCode: null,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("EPS Merchant API", () => {
  it("generates the documented Base64 HMACSHA512 hash", () => {
    const expected = createHmac("sha512", Buffer.from("test-hash-key", "utf8"))
      .update("merchant@example.test", "utf8")
      .digest("base64");

    expect(generateEpsHash("merchant@example.test", "test-hash-key")).toBe(
      expected
    );
  });

  it("keeps sandbox and production credentials isolated", () => {
    configureCredentials();

    expect(getEpsConfig("sandbox")?.apiBase).toBe(
      "https://sandboxpgapi.eps.com.bd/v1"
    );
    expect(getEpsConfig("production")?.apiBase).toBe(
      "https://pgapi.eps.com.bd/v1"
    );
    expect(isEpsConfigured("sandbox")).toBe(true);

    vi.stubEnv("EPS_PRODUCTION_HASH_KEY", "");
    expect(isEpsConfigured("production")).toBe(false);
  });

  it("uses the existing EPS store ID only as a sandbox migration fallback", () => {
    configureCredentials();
    vi.stubEnv("EPS_SANDBOX_STORE_ID", "");
    vi.stubEnv("EPS_STORE_ID", "legacy-sandbox-store");
    vi.stubEnv("EPS_PRODUCTION_STORE_ID", "");

    expect(getEpsConfig("sandbox")?.storeId).toBe("legacy-sandbox-store");
    expect(getEpsConfig("production")).toBeNull();
  });

  it("requests a token and initializes using the EPS Merchant API contract", async () => {
    configureCredentials();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        tokenResponse("sandbox-token")
      )
      .mockResolvedValueOnce(
        jsonResponse({
          TransactionId: "eps-reference",
          RedirectURL: "https://pg.eps.com.bd/PG?data=eps-reference",
          ErrorMessage: "",
          ErrorCode: null,
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const checkout = await initiateEpsCheckout(
      {
        tranId: "20261203123456789",
        amount: 125,
        customerName: "Test User",
        customerEmail: "test@example.test",
        successUrl: "https://app.example.test/success",
        failUrl: "https://app.example.test/fail",
        cancelUrl: "https://app.example.test/cancel",
        productName: "Growth",
      },
      "sandbox"
    );

    expect(checkout.gatewayUrl).toBe(
      "https://pg.eps.com.bd/PG?data=eps-reference"
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://sandboxpgapi.eps.com.bd/v1/Auth/GetToken"
    );

    const initializeRequest = fetchMock.mock.calls[1][1] as RequestInit;
    const initializeBody = JSON.parse(String(initializeRequest.body));
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://sandboxpgapi.eps.com.bd/v1/EPSEngine/InitializeEPS"
    );
    expect(initializeBody).toMatchObject({
      merchantId: "sandbox-merchant",
      storeId: "sandbox-store",
      merchantTransactionId: "20261203123456789",
      transactionTypeId: 1,
      totalAmount: 125,
    });
    expect(
      (initializeRequest.headers as Record<string, string>)["x-hash"]
    ).toBe(generateEpsHash("20261203123456789", "sandbox-hash-key"));
  });

  it("verifies with the production endpoint and merchant transaction ID", async () => {
    configureCredentials();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        tokenResponse("production-token")
      )
      .mockResolvedValueOnce(
        jsonResponse({
          MerchantTransactionId: "20261203123456789",
          Status: "Success",
          TotalAmount: "125.00",
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyEpsTransaction(
      "20261203123456789",
      "production"
    );

    expect(result.status).toBe("complete");
    const verificationRequest = fetchMock.mock.calls[1][1] as RequestInit;
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      "https://pgapi.eps.com.bd/v1/EPSEngine/CheckMerchantTransactionStatus?merchantTransactionId=20261203123456789"
    );
    expect(verificationRequest.method).toBe("GET");
    expect(
      (verificationRequest.headers as Record<string, string>)["x-hash"]
    ).toBe(generateEpsHash("20261203123456789", "production-hash-key"));
  });

  it("normalizes EPS status and verifies returned amounts in minor units", () => {
    expect(normalizeEpsStatus({ Status: "Success" })).toBe("complete");
    expect(normalizeEpsStatus({ Status: "Cancelled" })).toBe("cancelled");
    expect(normalizeEpsStatus({ Status: "Unknown" })).toBe("pending");
    expect(isEpsAmountMatch("125.00", 125)).toBe(true);
    expect(isEpsAmountMatch("124.99", 125)).toBe(false);
    expect(isEpsAmountMatch(undefined, 125)).toBe(false);

    const metadata = buildEpsMetadata({
      MerchantTransactionId: "merchant-reference",
      EpsTransactionId: "eps-reference",
      TotalAmount: "125.00",
      Status: "Success",
      FinancialEntity: "Card",
    });
    expect(metadata.eps_merchant_transaction_id).toBe("merchant-reference");
    expect(metadata.eps_transaction_id).toBe("eps-reference");
    expect(metadata.eps_total_amount).toBe("125.00");
    expect(metadata.eps_status).toBe("Success");
  });

  it("rejects a checkout redirect URL outside EPS domains", async () => {
    configureCredentials();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        tokenResponse("sandbox-token")
      )
      .mockResolvedValueOnce(
        jsonResponse({
          TransactionId: "eps-reference",
          RedirectURL: "https://attacker.example.test/pay",
          ErrorMessage: "",
          ErrorCode: null,
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      initiateEpsCheckout(
        {
          tranId: "20261203123456789",
          amount: 1,
          customerName: "Test User",
          customerEmail: "test@example.test",
          successUrl: "https://app.example.test/success",
          failUrl: "https://app.example.test/fail",
          cancelUrl: "https://app.example.test/cancel",
        },
        "sandbox"
      )
    ).rejects.toThrow("unexpected checkout URL");
  });

  it("accepts a token whose expireDate is already past (EPS sandbox quirk)", async () => {
    configureCredentials();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          token: "sandbox-token",
          // The sandbox returns issuance time (or a few seconds before) here.
          expireDate: new Date(Date.now() - 5_000).toISOString(),
          errorMessage: null,
          errorCode: null,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          TransactionId: "eps-reference",
          RedirectURL: "https://pg.eps.com.bd/PG?data=eps-reference",
          ErrorMessage: "",
          ErrorCode: null,
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const checkout = await initiateEpsCheckout(
      {
        tranId: "20261203123456789",
        amount: 1,
        customerName: "Test User",
        customerEmail: "test@example.test",
        successUrl: "https://app.example.test/success",
        failUrl: "https://app.example.test/fail",
        cancelUrl: "https://app.example.test/cancel",
      },
      "sandbox"
    );

    expect(checkout.transactionId).toBe("eps-reference");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
