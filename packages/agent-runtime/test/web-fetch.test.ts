import { describe, expect, it } from "bun:test";
import { assertSafePublicUrl } from "../src/nodes/web-fetch";

describe("web-fetch URL safety", () => {
  it("rejects localhost and private address literals", async () => {
    await expect(assertSafePublicUrl("http://localhost:3001/health")).rejects.toThrow(
      "内部网络",
    );
    await expect(assertSafePublicUrl("http://127.0.0.1/secret")).rejects.toThrow(
      "内部网络",
    );
    await expect(assertSafePublicUrl("http://[::1]/secret")).rejects.toThrow(
      "内部网络",
    );
  });

  it("rejects credentials and non-http protocols", async () => {
    await expect(assertSafePublicUrl("http://user:pass@example.com/")).rejects.toThrow(
      "用户名或密码",
    );
    await expect(assertSafePublicUrl("file:///etc/passwd")).rejects.toThrow(
      "http://",
    );
  });
});
