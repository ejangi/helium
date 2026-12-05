import { describe, expect, it } from "vitest";
import { apiPath } from "./api.ts";

describe("apiPath", () => {
  it("prefixes API paths at root base URL", () => {
    expect(apiPath("/api/auth/status", "/")).toBe("/api/auth/status");
    expect(apiPath("/auth/status", "/")).toBe("/api/auth/status");
  });

  it("prefixes API paths under a configured sub-directory", () => {
    expect(apiPath("/api/auth/status", "/up/")).toBe("/up/api/auth/status");
    expect(apiPath("/api/auth/token", "up")).toBe("/up/api/auth/token");
    expect(apiPath("/auth/mock", "/finance/up/")).toBe("/finance/up/api/auth/mock");
  });
});
