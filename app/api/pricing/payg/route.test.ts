import { describe, expect, it } from "vitest";

import { WALLET_MINIMUM_TOP_UP_BDT } from "@/lib/domain/wallet-billing";

import { GET } from "./route";

describe("GET /api/pricing/payg", () => {
  it("returns the public BDT minimum top-up as a decimal string without internal rates", async () => {
    const response = await GET();
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      currency: "BDT",
      minimumTopUpBdt: String(WALLET_MINIMUM_TOP_UP_BDT),
    });
  });
});
