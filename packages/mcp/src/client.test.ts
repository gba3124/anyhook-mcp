import { afterEach, describe, expect, it, vi } from "vitest";
import { AnyHookClient } from "./client";

const client = () => new AnyHookClient({ apiKey: "ahk_live_" + "0".repeat(48), apiBase: "https://anyhook.example", mode: "remote" });

afterEach(() => vi.unstubAllGlobals());

describe("search values never leave in a URL or an error", () => {
  it("posts a payload search as a body, not a query string", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ events: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await client().listEvents({ q: "canary-jane@example.com", appSlug: "shop" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://anyhook.example/api/v1/events/search");
    expect(url).not.toContain("canary");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ app_slug: "shop", q: "canary-jane@example.com" });
  });

  it("names only the path when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      throw new TypeError(`fetch failed for ${url}`);
    }));
    const err = await client().listEvents({ event_type: "canary.type" }).catch((e: Error) => e);
    expect(String((err as Error).message)).toContain("/api/v1/events");
    expect(String((err as Error).message)).not.toContain("canary");
  });
});
