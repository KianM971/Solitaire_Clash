import { describe, expect, it } from "vitest";
import {
  buildInviteLink,
  inviteMessage,
  isInviteCode,
  parseInviteUrl,
  readInviteCode,
} from "./inviteLink.ts";

describe("invite links", () => {
  it("builds the placeholder link", () => {
    expect(buildInviteLink("K7QX2M")).toBe("solitaireclash://invite/K7QX2M");
  });

  it("refuses to build a link for something that is not a code", () => {
    expect(() => buildInviteLink("a/b")).toThrow();
  });

  it("reads the code back from the link it builds", () => {
    expect(parseInviteUrl(buildInviteLink("abc_123-XY"))).toBe("abc_123-XY");
  });

  it("accepts the scheme link with extra slashes, a query or a fragment", () => {
    expect(parseInviteUrl("solitaireclash:///invite/K7QX2M")).toBe("K7QX2M");
    expect(parseInviteUrl("solitaireclash://invite/K7QX2M/")).toBe("K7QX2M");
    expect(parseInviteUrl("solitaireclash://invite/K7QX2M?from=share#x")).toBe("K7QX2M");
    expect(parseInviteUrl("  SolitaireClash://invite/K7QX2M ")).toBe("K7QX2M");
  });

  it("accepts Expo Go development links", () => {
    expect(parseInviteUrl("exp://192.168.1.20:8081/--/invite/K7QX2M")).toBe("K7QX2M");
  });

  it("returns null for anything else", () => {
    for (const url of [
      "",
      "K7QX2M",
      "https://solitaireclash.app/invite/K7QX2M",
      "otherapp://invite/K7QX2M",
      "solitaireclash://match/K7QX2M",
      "solitaireclash://invite",
      "solitaireclash://invite/K7QX2M/extra",
      "solitaireclash://invite/abc",
      "solitaireclash://invite/K7%20QX",
      "exp://192.168.1.20:8081/invite/K7QX2M",
    ]) {
      expect(parseInviteUrl(url)).toBeNull();
    }
  });

  it("checks the code format", () => {
    expect(isInviteCode("K7QX")).toBe(true);
    expect(isInviteCode("a".repeat(32))).toBe(true);
    expect(isInviteCode("K7Q")).toBe(false);
    expect(isInviteCode("a".repeat(33))).toBe(false);
    expect(isInviteCode("K7 QX")).toBe(false);
  });
});

describe("reading a code from typed or pasted text", () => {
  // Like the server's: 16 random bytes in base64url.
  const code = "-hT3_kQ9xLw2ZbN0aRfGmA";

  it("takes the code itself, a link and the whole shared message", () => {
    for (const text of [
      code,
      ` ${code}\n`,
      `solitaireclash://invite/${code}`,
      inviteMessage(code),
    ]) {
      expect(readInviteCode(text)).toBe(code);
    }
    expect(readInviteCode(`Hey! Code: ${code} see you`)).toBe(code);
  });

  it("finds nothing in other text", () => {
    for (const text of [
      "",
      "abc",
      "join my match",
      "Code: ?",
      "https://example.com/invite/ABCDEF",
    ]) {
      expect(readInviteCode(text)).toBeNull();
    }
  });
});
