import { describe, expect, it } from "vitest";
import { cdnCacheControl } from "./cdn-cache";

const list = { fetchedAt: 1_000_000, revalidate: 240, expire: 300 };
const at = (seconds: number) => cdnCacheControl(list, list.fetchedAt + seconds * 1000);

describe("cdnCacheControl", () => {
  it("gives a new list its full lifetime", () => {
    expect(at(0)).toBe("max-age=240, stale-while-revalidate=60");
  });

  it("subtracts the list's age, so it still expires after 5 minutes", () => {
    expect(at(100)).toBe("max-age=140, stale-while-revalidate=60");
    expect(at(250)).toBe("max-age=1, stale-while-revalidate=49");
    expect(at(299)).toBe("max-age=1, stale-while-revalidate=0");
  });

  it("doesn't cache an expired list", () => {
    expect(at(300)).toBe("no-store");
    expect(at(1000)).toBe("no-store");
  });

  it("refreshes sooner after a temporary feed failure", () => {
    expect(cdnCacheControl({ ...list, revalidate: 120 }, list.fetchedAt)).toBe(
      "max-age=120, stale-while-revalidate=180",
    );
  });
});
