import { describe, expect, it } from "vitest";
import { readSvix, svixKeyBytes, withinWindow } from "./svix";

const get = (h: Record<string, string>) => (name: string) => h[name];

describe("readSvix", () => {
  it("one complete family", () => {
    expect(readSvix(get({ "svix-id": "m", "svix-timestamp": "1", "svix-signature": "v1,AA== v1,BB==" }))).toMatchObject({
      id: "m", timestamp: "1", signatures: ["AA==", "BB=="],
    });
  });
  it("an empty header counts as present, so a family with one is incomplete or invalid", () => {
    expect(readSvix(get({ "svix-id": "", "svix-timestamp": "1", "svix-signature": "v1,AA==" }))).toBeNull();
  });
  it("a partial second family, or two differing ones: null", () => {
    expect(readSvix(get({ "svix-id": "m", "svix-timestamp": "1", "svix-signature": "v1,AA==", "webhook-id": "m" }))).toBeNull();
    expect(readSvix(get({
      "svix-id": "m", "svix-timestamp": "1", "svix-signature": "v1,AA==",
      "webhook-id": "m", "webhook-timestamp": "2", "webhook-signature": "v1,AA==",
    }))).toBeNull();
  });
  it("no v1 entry, or a timestamp that is not plain seconds: null", () => {
    expect(readSvix(get({ "svix-id": "m", "svix-timestamp": "1", "svix-signature": "v1a,AA==" }))).toBeNull();
    expect(readSvix(get({ "svix-id": "m", "svix-timestamp": "-1", "svix-signature": "v1,AA==" }))).toBeNull();
  });
});

describe("withinWindow", () => {
  it("counts to the millisecond", () => {
    expect(withinWindow("100", 400_000, 300)).toBe(true);
    expect(withinWindow("100", 400_001, 300)).toBe(false);
    expect(withinWindow("100", 400_500, 300)).toBe(false); // 300.5 s: a whole-second floor would have let it through
    expect(withinWindow("100", 0, 100)).toBe(true);
    expect(withinWindow("1.5", 1_500, 5)).toBe(false);
  });
});

describe("svixKeyBytes: canonical base64 only", () => {
  it("decodes a canonical key", () => {
    expect(svixKeyBytes("whsec_" + btoa("k".repeat(24)))).toHaveLength(24);
  });
  it("refuses stray pad bits, the url-safe alphabet, missing padding and junk", () => {
    expect(svixKeyBytes("whsec_AB==")).toBeNull(); // decodes to 0x00, re-encodes as AA==
    expect(svixKeyBytes("whsec_AAB=")).toBeNull();
    expect(svixKeyBytes("whsec_a-b_")).toBeNull();
    expect(svixKeyBytes("whsec_AAA")).toBeNull();
    expect(svixKeyBytes("whsec_")).toBeNull();
    expect(svixKeyBytes("whsec_AA AA")).toBeNull();
  });
});
