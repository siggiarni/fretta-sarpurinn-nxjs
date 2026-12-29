import { describe, expect, it } from "vitest";
import { formatDate } from "./format-date";

describe("formatDate", () => {
  it("formats as dd.MM.yyyy HH:mm", () => {
    expect(formatDate("2026-03-05T08:07:00.000Z")).toBe("05.03.2026 08:07");
  });

  it("uses Icelandic time (UTC all year, no daylight saving)", () => {
    // Summer: London is UTC+1, Reykjavik stays on UTC.
    expect(formatDate("2026-07-01T12:00:00.000Z")).toBe("01.07.2026 12:00");
    // An offset timestamp is converted to Icelandic time.
    expect(formatDate("2026-07-01T23:30:00+02:00")).toBe("01.07.2026 21:30");
  });

  it("uses a 24-hour clock, with midnight as 00", () => {
    expect(formatDate("2026-12-31T00:05:00.000Z")).toBe("31.12.2026 00:05");
    expect(formatDate("2026-12-31T23:59:00.000Z")).toBe("31.12.2026 23:59");
  });
});
