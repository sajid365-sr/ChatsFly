import { describe, expect, it } from "vitest";

import { isAdminRole, isInternalRole } from "./admin-rbac";

describe("isAdminRole", () => {
  it("keeps admin portal access limited to admin roles", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("super_admin")).toBe(true);
    expect(isAdminRole("internal")).toBe(false);
    expect(isAdminRole("user")).toBe(false);
    expect(isAdminRole(null)).toBe(false);
  });
});

describe("isInternalRole", () => {
  it("includes the internal role and both admin roles", () => {
    expect(isInternalRole("internal")).toBe(true);
    expect(isInternalRole("admin")).toBe(true);
    expect(isInternalRole("super_admin")).toBe(true);
  });

  it("excludes ordinary users and empty roles", () => {
    expect(isInternalRole("user")).toBe(false);
    expect(isInternalRole("")).toBe(false);
    expect(isInternalRole(undefined)).toBe(false);
    expect(isInternalRole(null)).toBe(false);
  });
});
