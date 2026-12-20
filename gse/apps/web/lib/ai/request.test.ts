import { describe, expect, it } from "vitest";

import { RequestTooLargeError, readBodyWithinCap, type CappedRequest } from "./request";

function fakeRequest(body: string, contentLength?: string): CappedRequest {
  return {
    headers: { get: (name) => (name === "content-length" ? (contentLength ?? null) : null) },
    text: async () => body,
  };
}

describe("readBodyWithinCap", () => {
  it("returns the body when it is within the cap", async () => {
    const body = '{"ok":true}';
    await expect(readBodyWithinCap(fakeRequest(body), 1024)).resolves.toBe(body);
  });

  it("rejects on a Content-Length over the cap before reading the body", async () => {
    let read = false;
    const request: CappedRequest = {
      headers: { get: () => "5000" },
      text: async () => {
        read = true;
        return "x";
      },
    };
    await expect(readBodyWithinCap(request, 1024)).rejects.toBeInstanceOf(RequestTooLargeError);
    expect(read).toBe(false);
  });

  it("rejects a body whose decoded size exceeds the cap even when the header lies", async () => {
    const body = "a".repeat(2048);
    await expect(readBodyWithinCap(fakeRequest(body, "1"), 1024)).rejects.toBeInstanceOf(
      RequestTooLargeError,
    );
  });

  it("measures the cap in bytes, not characters", async () => {
    // 600 two-byte characters = 1200 bytes, over a 1000-byte cap.
    const body = "é".repeat(600);
    await expect(readBodyWithinCap(fakeRequest(body), 1000)).rejects.toBeInstanceOf(
      RequestTooLargeError,
    );
  });
});
