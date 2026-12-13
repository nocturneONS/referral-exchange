import { describe, expect, it } from "vitest";
import { safeExternalHref } from "../packages/auth-smoke-test/src/safe-url.js";

describe("safeExternalHref", () => {
  it("allows explicit HTTP and HTTPS URLs", () => {
    expect(safeExternalHref("https://example.com/ref?a=1")).toBe("https://example.com/ref?a=1");
    expect(safeExternalHref("http://example.com/ref")).toBe("http://example.com/ref");
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "//attacker.example/path",
    "https://user:password@example.com/",
    "not a URL",
    "",
    null,
    42,
  ])("rejects unsafe or invalid URL input: %s", (value) => {
    expect(safeExternalHref(value)).toBeUndefined();
  });

  it("rejects excessively long URL values", () => {
    expect(safeExternalHref("https://example.com/" + "a".repeat(4096))).toBeUndefined();
  });
});
