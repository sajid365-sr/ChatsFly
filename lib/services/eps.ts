import "server-only";
import { createHmac, randomInt } from "crypto";
import { Prisma } from "@prisma/client";

export type EpsEnvironment = "sandbox" | "production";

interface EpsConfig {
  username: string;
  password: string;
  merchantId: string;
  storeId: string;
  hashKey: string;
  apiBase: string;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

const API_BASES: Record<EpsEnvironment, string> = {
  sandbox: "https://sandboxpgapi.eps.com.bd/v1",
  production: "https://pgapi.eps.com.bd/v1",
};

const tokenCache: Partial<Record<EpsEnvironment, CachedToken>> = {};

/**
 * How long to cache a token when EPS' `expireDate` is unusable or already past.
 *
 * ⚠️ The sandbox currently returns an `expireDate` (and JWT `exp`) equal to —
 *    or a few seconds *before* — the moment the token is issued, yet the token
 *    is still accepted by the engine. Rejecting it on the expiry check made
 *    every sandbox checkout fail with "EPS returned an invalid token expiry".
 *    A short fallback keeps the working token cached without trusting a value
 *    that is demonstrably wrong.
 */
const TOKEN_FALLBACK_TTL_MS = 5 * 60_000;

export function getEpsConfig(
  environment: EpsEnvironment
): EpsConfig | null {
  const prefix = environment === "sandbox" ? "EPS_SANDBOX" : "EPS_PRODUCTION";
  const values = {
    username: process.env[`${prefix}_USERNAME`],
    password: process.env[`${prefix}_PASSWORD`],
    merchantId: process.env[`${prefix}_MERCHANT_ID`],
    storeId:
      process.env[`${prefix}_STORE_ID`] ||
      (environment === "sandbox" ? process.env.EPS_STORE_ID : undefined),
    hashKey: process.env[`${prefix}_HASH_KEY`],
  };

  if (Object.values(values).some((value) => !value?.trim())) {
    return null;
  }

  return {
    username: values.username!,
    password: values.password!,
    merchantId: values.merchantId!,
    storeId: values.storeId!,
    hashKey: values.hashKey!,
    apiBase: API_BASES[environment],
  };
}

export function isEpsConfigured(environment: EpsEnvironment): boolean {
  return getEpsConfig(environment) !== null;
}

export function generateEpsHash(value: string, hashKey: string): string {
  return createHmac("sha512", Buffer.from(hashKey, "utf8"))
    .update(value, "utf8")
    .digest("base64");
}

export function createEpsTransactionId(now = Date.now()): string {
  return `${now}${randomInt(0, 1_000_000).toString().padStart(6, "0")}`;
}

export interface EpsCheckoutParams {
  tranId: string;
  amount: number;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  productName?: string;
  productCategory?: string;
  customerAddress?: string;
  customerCity?: string;
  customerState?: string;
  customerPostcode?: string;
}

export interface EpsCheckoutResponse {
  gatewayUrl: string;
  transactionId: string;
}

export type EpsNormalizedStatus =
  | "complete"
  | "failed"
  | "cancelled"
  | "pending";

async function readJsonObject(response: Response): Promise<Record<string, unknown>> {
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new Error("EPS returned an invalid JSON response");
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("EPS returned an invalid response");
  }

  return value as Record<string, unknown>;
}

function providerError(data: Record<string, unknown>): string | null {
  const message = data.ErrorMessage ?? data.errorMessage;
  return typeof message === "string" && message.trim() ? message : null;
}

function requireEpsConfig(environment: EpsEnvironment): EpsConfig {
  const config = getEpsConfig(environment);
  if (!config) {
    throw new Error(
      `EPS ${environment} credentials are not configured. Set EPS_${environment === "sandbox" ? "SANDBOX" : "PRODUCTION"}_USERNAME, PASSWORD, MERCHANT_ID, STORE_ID, and HASH_KEY.`
    );
  }
  return config;
}

async function getEpsToken(
  environment: EpsEnvironment,
  config: EpsConfig
): Promise<string> {
  const cached = tokenCache[environment];
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.token;
  }

  const response = await fetch(`${config.apiBase}/Auth/GetToken`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hash": generateEpsHash(config.username, config.hashKey),
    },
    body: JSON.stringify({
      userName: config.username,
      password: config.password,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await readJsonObject(response);

  if (!response.ok) {
    throw new Error(`EPS authentication failed (HTTP ${response.status})`);
  }

  const message = providerError(data);
  if (message) {
    throw new Error(`EPS authentication failed: ${message}`);
  }

  if (typeof data.token !== "string" || !data.token.trim()) {
    throw new Error("EPS authentication response is missing its token");
  }

  // Treat `expireDate` as advisory rather than a hard failure. Use it when it
  // is genuinely in the future; otherwise fall back to a short cache window
  // (see TOKEN_FALLBACK_TTL_MS for the sandbox quirk this handles).
  const parsedExpiry =
    typeof data.expireDate === "string" ? Date.parse(data.expireDate) : NaN;
  const expiresAt =
    Number.isFinite(parsedExpiry) && parsedExpiry > Date.now()
      ? parsedExpiry
      : Date.now() + TOKEN_FALLBACK_TTL_MS;

  tokenCache[environment] = { token: data.token, expiresAt };
  return data.token;
}

export async function initiateEpsCheckout(
  params: EpsCheckoutParams,
  environment: EpsEnvironment = "production"
): Promise<EpsCheckoutResponse> {
  const config = requireEpsConfig(environment);
  const token = await getEpsToken(environment, config);
  const payload = {
    merchantId: config.merchantId,
    storeId: config.storeId,
    CustomerOrderId: `Order${params.tranId}`,
    merchantTransactionId: params.tranId,
    transactionTypeId: 1,
    financialEntityId: 0,
    transitionStatusId: 0,
    totalAmount: params.amount,
    ipAddress: "0.0.0.0",
    version: "1",
    successUrl: params.successUrl,
    failUrl: params.failUrl,
    cancelUrl: params.cancelUrl,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    CustomerAddress: params.customerAddress || "Dhaka",
    CustomerAddress2: "",
    CustomerCity: params.customerCity || "Dhaka",
    CustomerState: params.customerState || "Dhaka",
    CustomerPostcode: params.customerPostcode || "1200",
    CustomerCountry: "BD",
    CustomerPhone: params.customerPhone || "N/A",
    ShipmentName: params.customerName,
    ShipmentAddress: params.customerAddress || "Dhaka",
    ShipmentAddress2: "",
    ShipmentCity: params.customerCity || "Dhaka",
    ShipmentState: params.customerState || "Dhaka",
    ShipmentPostcode: params.customerPostcode || "1200",
    ShipmentCountry: "BD",
    ValueA: params.tranId,
    ValueB: "",
    ValueC: "",
    ValueD: "",
    ShippingMethod: "NO",
    NoOfItem: "1",
    ProductName: params.productName || "ChatsFly Subscription",
    ProductProfile: "general",
    ProductCategory: params.productCategory || "SaaS",
    ProductList: [],
  };

  const response = await fetch(`${config.apiBase}/EPSEngine/InitializeEPS`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "x-hash": generateEpsHash(params.tranId, config.hashKey),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await readJsonObject(response);

  if (!response.ok) {
    throw new Error(`EPS checkout initialization failed (HTTP ${response.status})`);
  }

  const message = providerError(data);
  if (message || data.ErrorCode) {
    throw new Error(`EPS checkout initialization failed: ${message || "Provider error"}`);
  }

  if (typeof data.RedirectURL !== "string" || typeof data.TransactionId !== "string") {
    throw new Error("EPS checkout response is missing its redirect URL or transaction ID");
  }

  const redirectUrl = new URL(data.RedirectURL);
  if (
    redirectUrl.protocol !== "https:" ||
    !["pg.eps.com.bd", "sandboxpg.eps.com.bd"].includes(redirectUrl.hostname)
  ) {
    throw new Error("EPS returned an unexpected checkout URL");
  }

  return {
    gatewayUrl: redirectUrl.toString(),
    transactionId: data.TransactionId,
  };
}

export async function verifyEpsTransaction(
  merchantTransactionId: string,
  environment: EpsEnvironment = "production"
): Promise<{ status: EpsNormalizedStatus; raw: Record<string, unknown> }> {
  const config = requireEpsConfig(environment);
  const token = await getEpsToken(environment, config);
  const url = new URL(
    `${config.apiBase}/EPSEngine/CheckMerchantTransactionStatus`
  );
  url.searchParams.set("merchantTransactionId", merchantTransactionId);

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-hash": generateEpsHash(merchantTransactionId, config.hashKey),
    },
    signal: AbortSignal.timeout(15_000),
  });
  const data = await readJsonObject(response);

  if (!response.ok) {
    throw new Error(`EPS transaction verification failed (HTTP ${response.status})`);
  }

  const message = providerError(data);
  if (message || data.ErrorCode) {
    throw new Error(`EPS transaction verification failed: ${message || "Provider error"}`);
  }

  const returnedId = data.MerchantTransactionId ?? data.merchantTransactionId;
  if (typeof returnedId === "string" && returnedId !== merchantTransactionId) {
    throw new Error("EPS returned a different merchant transaction ID");
  }

  return { status: normalizeEpsStatus(data), raw: data };
}

export function normalizeEpsStatus(
  data: Record<string, unknown>
): EpsNormalizedStatus {
  const raw = String(
    data.Status ??
      data.status ??
      data.payment_status ??
      data.tran_status ??
      ""
  ).toUpperCase();

  if (["VALID", "VALIDATED", "PAID", "SUCCESS"].includes(raw)) {
    return "complete";
  }

  if (["FAILED", "FAILURE", "DECLINED", "INVALID"].includes(raw)) {
    return "failed";
  }

  if (["CANCELLED", "CANCELED", "CANCEL"].includes(raw)) {
    return "cancelled";
  }

  return "pending";
}

export function isEpsAmountMatch(
  actual: unknown,
  expected: number
): boolean {
  if (typeof actual !== "number" && typeof actual !== "string") {
    return false;
  }

  const actualAmount = Number(actual);
  return (
    Number.isFinite(actualAmount) &&
    Math.round(actualAmount * 100) === Math.round(expected * 100)
  );
}

export function buildEpsMetadata(
  data: Record<string, unknown>
): Prisma.InputJsonObject {
  const getValue = (...keys: string[]) => {
    const value = keys.map((key) => data[key]).find((item) => item != null);
    return value == null ? undefined : String(value);
  };

  return {
    ...(getValue("MerchantTransactionId", "merchantTransactionId", "tran_id")
      ? {
          eps_merchant_transaction_id: getValue(
            "MerchantTransactionId",
            "merchantTransactionId",
            "tran_id"
          )!,
        }
      : {}),
    ...(getValue("EpsTransactionId", "EPSTransactionId", "TransactionId")
      ? {
          eps_transaction_id: getValue(
            "EpsTransactionId",
            "EPSTransactionId",
            "TransactionId"
          )!,
        }
      : {}),
    ...(getValue("TotalAmount", "totalAmount", "amount")
      ? {
          eps_total_amount: getValue("TotalAmount", "totalAmount", "amount")!,
        }
      : {}),
    ...(getValue("TransactionDate", "transactionDate")
      ? {
          eps_transaction_date: getValue(
            "TransactionDate",
            "transactionDate"
          )!,
        }
      : {}),
    ...(getValue("FinancialEntity", "financialEntity")
      ? {
          financial_entity: getValue("FinancialEntity", "financialEntity")!,
        }
      : {}),
    ...(getValue("ErrorCode", "errorCode")
      ? { eps_error_code: getValue("ErrorCode", "errorCode")! }
      : {}),
    eps_status: getValue("Status", "status") ?? "",
    verified_at: new Date().toISOString(),
  };
}
