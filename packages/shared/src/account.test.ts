import { describe, expect, test } from "vitest";
import { PLAYER_NAME_LENGTH, parsePlayerName } from "./index.ts";

const { min, max } = PLAYER_NAME_LENGTH;

describe("player names", () => {
  test.each([
    "Mia",
    "Player-1234",
    "Anna Lena",
    "O’Neil",
    "x_X.99",
    "Zoë",
    "Nguyễn Thị Ánh",
    "Дмитрий",
    "Ελένη",
    "محمد",
    "אברהם",
    "สมชาย",
    "अनुष्का",
    "山田太郎",
    "김민준",
    // With an invisible joiner that these names are written with.
    "علی\u200Cرضا",
    "ශ්\u200Dරී ලංකා",
    // A variant of the first character, as some Japanese names have it.
    "葛\u{E0100}城市",
  ])("%s is allowed and stays as it is", (name) => {
    expect(parsePlayerName(name)).toBe(name.normalize("NFC"));
  });

  test("the length counts characters, not the parts that store them", () => {
    expect(parsePlayerName("a".repeat(min - 1))).toBeNull();
    expect(parsePlayerName("a".repeat(min))).toBe("a".repeat(min));
    expect(parsePlayerName("a".repeat(max))).toBe("a".repeat(max));
    expect(parsePlayerName("a".repeat(max + 1))).toBeNull();

    expect(parsePlayerName("🃏".repeat(max))).toBe("🃏".repeat(max));
    expect(parsePlayerName("🃏".repeat(max + 1))).toBeNull();
    expect(parsePlayerName("🃏🃏")).toBeNull();
    // No single character for this letter with its accent exists.
    expect(parsePlayerName("x\u0301".repeat(max))).toBe("x\u0301".repeat(max));
    expect(parsePlayerName("x\u0301".repeat(min - 1))).toBeNull();
  });

  test.each(["❤️❤️❤️", "Ann ❤️\u200D🔥", "👍🏽👍🏽", "Mia 🇦🇹", "👨\u200D👩\u200D👧 Fam", "1️⃣2️⃣3️⃣"])(
    "emoji made of several parts stay whole: %s",
    (name) => {
      expect(parsePlayerName(name)).toBe(name);
    },
  );

  test("spaces at the ends go away, and several in a row become one", () => {
    expect(parsePlayerName("  Mia \n")).toBe("Mia");
    expect(parsePlayerName("Anna   Lena")).toBe("Anna Lena");
    expect(parsePlayerName("Anna\u00A0\u3000Lena")).toBe("Anna Lena");
    expect(parsePlayerName(" ab ")).toBeNull();
    expect(parsePlayerName(` ${"a".repeat(max)} `)).toBe("a".repeat(max));
    for (const empty of ["", " ", "     ", "\u3000\u3000\u3000", "\n\n\n"]) {
      expect(parsePlayerName(empty)).toBeNull();
    }
  });

  test("the same name written in two ways is stored the same", () => {
    expect(parsePlayerName("Zoe\u0308")).toBe("Zo\u00EB");
  });

  test.each([
    ["a line break", "\n"],
    ["a tab", "\t"],
    ["a zero byte", "\0"],
    ["a line separator", "\u2028"],
    ["a zero-width space", "\u200B"],
    ["a soft hyphen", "\u00AD"],
    ["a word joiner", "\u2060"],
    ["a byte order mark", "\uFEFF"],
    ["a left-to-right mark", "\u200E"],
    ["a direction override", "\u202E"],
    ["a direction isolate", "\u2066"],
    ["a Hangul filler", "\u3164"],
    ["a blank Braille pattern", "\u2800"],
    ["a private character", "\uE000"],
    ["an invisible tag", "\u{E0041}"],
    ["half an emoji", "\uD83C"],
    ["two joiners in a row", "\u200D\u200D"],
    ["two variants in a row", "\uFE0F\uFE0F"],
    ["a joiner next to a space", " \u200D"],
    ["an accent on a space", " \u0301"],
    ["six accents", "\u0316".repeat(6)],
    ["six accents with joiners", "\u0316\u200D".repeat(6)],
  ])("%s inside a name is not allowed", (_, part) => {
    expect(parsePlayerName(`Anna${part}Lena`)).toBeNull();
  });

  test("a name cannot consist of something invisible, or start with an accent", () => {
    for (const part of ["\u200B", "\u200D", "\u3164", "\u2800", "\uFE0F", "\u0301", "\u202E"]) {
      expect(parsePlayerName(part.repeat(5))).toBeNull();
    }
    expect(parsePlayerName("\u0301Anna")).toBeNull();
    expect(parsePlayerName("Anna\u200D")).toBeNull();
  });

  test("anything but a text is not a name", () => {
    for (const value of [undefined, null, 12345, true, {}, ["Anna"], { displayName: "Anna" }]) {
      expect(parsePlayerName(value)).toBeNull();
    }
  });

  test("a stored name comes out unchanged, so that sending it again is recognized", () => {
    const parts = [
      "a",
      "é",
      "e\u0301",
      " ",
      "\u00A0",
      "ی",
      "\u200C",
      "\u200D",
      "❤",
      "\uFE0F",
      "🃏",
    ];
    let allowed = 0;
    for (const a of parts) {
      for (const b of parts) {
        for (const c of parts) {
          for (const d of parts) {
            const name = parsePlayerName(a + b + c + d);
            if (name === null) continue;
            allowed++;
            expect(parsePlayerName(name)).toBe(name);
            expect(name.trim()).toBe(name);
          }
        }
      }
    }
    expect(allowed).toBeGreaterThan(1_000);
  });
});
