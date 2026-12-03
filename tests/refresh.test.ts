import { describe, expect, it } from "vitest";
import { clampRefreshMinutes, MAX_REFRESH_MINUTES } from "../src/refresh";

describe("clampRefreshMinutes", () => {
  it("keeps auto refresh between a minute and a day, or off", () => {
    expect(clampRefreshMinutes(0)).toBe(0);
    expect(clampRefreshMinutes(-5)).toBe(0);
    expect(clampRefreshMinutes(Number.NaN)).toBe(0);
    expect(clampRefreshMinutes(0.2)).toBe(1);
    expect(clampRefreshMinutes(15)).toBe(15);
    expect(clampRefreshMinutes(40_000)).toBe(MAX_REFRESH_MINUTES);
    expect(MAX_REFRESH_MINUTES * 60_000).toBeLessThan(2 ** 31);
  });
});
