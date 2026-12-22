import { describe, expect, it } from "vitest";

import { GET } from "./route";
import { POST } from "./track/route";

describe("retired referral APIs", () => {
  it("does not expose or mutate referral records", async () => {
    const [readResponse, trackResponse] = await Promise.all([GET(), POST()]);

    expect(readResponse.status).toBe(410);
    expect(trackResponse.status).toBe(410);
    await expect(readResponse.json()).resolves.toMatchObject({ code: "REFERRALS_RETIRED" });
    await expect(trackResponse.json()).resolves.toMatchObject({ code: "REFERRALS_RETIRED" });
  });
});
