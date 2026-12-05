import { describe, expect, it } from "vitest";
import { normalizeBasePath, resolveAllowedHosts, toViteBase, withBasePath } from "./basePath.ts";

describe("basePath utilities", () => {
  it("normalizes empty and root paths to an empty prefix", () => {
    expect(normalizeBasePath(undefined)).toBe("");
    expect(normalizeBasePath(null)).toBe("");
    expect(normalizeBasePath("")).toBe("");
    expect(normalizeBasePath("   ")).toBe("");
    expect(normalizeBasePath("/")).toBe("");
    expect(normalizeBasePath("///")).toBe("");
  });

  it("normalizes sub-directory paths with a single leading slash and no trailing slash", () => {
    expect(normalizeBasePath("up")).toBe("/up");
    expect(normalizeBasePath("/up")).toBe("/up");
    expect(normalizeBasePath("up/")).toBe("/up");
    expect(normalizeBasePath("/up/")).toBe("/up");
    expect(normalizeBasePath(" /finance/up/ ")).toBe("/finance/up");
    expect(normalizeBasePath("//finance//up//")).toBe("/finance/up");
  });

  it("rejects invalid base paths", () => {
    expect(() => normalizeBasePath("https://example.com/up")).toThrow(/Invalid BASE_PATH/);
    expect(() => normalizeBasePath("/up?foo=1")).toThrow(/Invalid BASE_PATH/);
    expect(() => normalizeBasePath("/up#hash")).toThrow(/Invalid BASE_PATH/);
    expect(() => normalizeBasePath("/up/../admin")).toThrow(/path traversal/);
    expect(() => normalizeBasePath("/my app")).toThrow(/Invalid BASE_PATH/);
  });

  it("formats Vite base paths with leading and trailing slashes", () => {
    expect(toViteBase("")).toBe("/");
    expect(toViteBase("/")).toBe("/");
    expect(toViteBase("up")).toBe("/up/");
    expect(toViteBase("/up/")).toBe("/up/");
    expect(toViteBase("finance/up")).toBe("/finance/up/");
  });

  it("joins base paths with route paths cleanly", () => {
    expect(withBasePath("", "/api/health")).toBe("/api/health");
    expect(withBasePath("/", "api/health")).toBe("/api/health");
    expect(withBasePath("up/", "/api/health")).toBe("/up/api/health");
    expect(withBasePath("/up", "api/auth/status")).toBe("/up/api/auth/status");
  });

  it("resolves allowed hosts with Tailscale .ts.net enabled by default", () => {
    expect(resolveAllowedHosts(undefined)).toEqual([".ts.net"]);
    expect(resolveAllowedHosts("")).toEqual([".ts.net"]);
    expect(resolveAllowedHosts("true")).toBe(true);
    expect(resolveAllowedHosts("*")).toBe(true);
    expect(resolveAllowedHosts("home.arpa, .local, .ts.net")).toEqual([
      ".ts.net",
      "home.arpa",
      ".local",
    ]);
  });
});
