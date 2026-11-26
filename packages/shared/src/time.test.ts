import { describe, it, expect } from "vitest";
import {
  PRESENT_YEAR,
  T_TOTAL,
  spanForZoom,
  yearToBp,
  bpToYear,
  eventBpRange,
  formatYearWithPrecision,
  formatEventTime,
  formatBpForSpan,
  zoomToFit,
} from "./time.js";
import type { DtlEvent } from "./types.js";

describe("year <-> BP", () => {
  it("round-trips", () => {
    expect(yearToBp(PRESENT_YEAR)).toBe(0);
    expect(bpToYear(0)).toBe(PRESENT_YEAR);
    expect(bpToYear(yearToBp(-3499))).toBe(-3499);
  });
});

describe("zoom", () => {
  it("level 1 spans the whole timeline; each level halves it", () => {
    expect(spanForZoom(1)).toBe(T_TOTAL);
    expect(spanForZoom(2)).toBe(T_TOTAL / 2);
    expect(spanForZoom(3)).toBe(T_TOTAL / 4);
  });

  it("zoomToFit covers the span with margin but not too loosely", () => {
    const duration = 100_000_000; // 100 Myr
    const z = zoomToFit(duration);
    expect(spanForZoom(z)).toBeGreaterThanOrEqual(duration * 1.2);
    expect(spanForZoom(z)).toBeLessThan(duration * 1.2 * 2);
  });

  it("zoomToFit clamps a whole-timeline span to level 1", () => {
    expect(zoomToFit(T_TOTAL)).toBe(1);
  });
});

describe("formatYearWithPrecision", () => {
  it("formats deep time", () => {
    const formationYear = PRESENT_YEAR - 4_540_000_000;
    expect(formatYearWithPrecision(formationYear, "mya")).toBe(
      "4.54 billion years ago",
    );
    const tenMa = PRESENT_YEAR - 10_000_000;
    expect(formatYearWithPrecision(tenMa, "mya")).toBe("10 million years ago");
  });

  it("formats calendar years with era", () => {
    expect(formatYearWithPrecision(-3499, "year")).toBe("3500 BCE");
    expect(formatYearWithPrecision(1969, "year")).toBe("1969 CE");
  });

  it("formats exact dates", () => {
    expect(
      formatYearWithPrecision(1969, "date", { month: 7, day: 20 }),
    ).toBe("1969-07-20");
  });
});

describe("eventBpRange", () => {
  it("treats a missing end as a point event", () => {
    const e: DtlEvent = {
      id: "x",
      name: "X",
      category: "geological",
      startYear: PRESENT_YEAR - 66_000_000,
      precision: "mya",
      importance: 1,
    };
    const { startBp, endBp } = eventBpRange(e);
    expect(startBp).toBe(66_000_000);
    expect(endBp).toBe(66_000_000);
  });

  it("older boundary has the larger BP value for a range", () => {
    const e: DtlEvent = {
      id: "r",
      name: "Range",
      category: "biological",
      startYear: PRESENT_YEAR - 230_000_000,
      endYear: PRESENT_YEAR - 66_000_000,
      precision: "mya",
      importance: 1,
    };
    const { startBp, endBp } = eventBpRange(e);
    expect(startBp).toBeGreaterThan(endBp);
  });
});

describe("formatEventTime", () => {
  it("uses the moon landing date", () => {
    const e: DtlEvent = {
      id: "moon",
      name: "Moon landing",
      category: "cultural",
      startYear: 1969,
      startMonth: 7,
      startDay: 20,
      precision: "date",
      importance: 1,
    };
    expect(formatEventTime(e)).toBe("1969-07-20");
  });
});

describe("formatBpForSpan", () => {
  it("renders the whole-timeline headline", () => {
    expect(formatBpForSpan(T_TOTAL, T_TOTAL)).toBe("4.54 billion years ago");
    expect(formatBpForSpan(0, T_TOTAL)).toBe("present");
  });

  it("does not collapse recent time to '0 million years ago'", () => {
    // The readout bug: a fixed "mya" precision rounds everything inside the
    // last half-million years to zero, so both ends of the range read alike.
    const top = formatBpForSpan(50_000, 20_000);
    const bottom = formatBpForSpan(30_000, 20_000);
    expect(top).not.toContain("0 million");
    expect(bottom).not.toContain("0 million");
    expect(top).not.toBe(bottom);
  });

  it("picks units from the magnitude", () => {
    expect(formatBpForSpan(2_500_000_000, 1e9)).toContain("billion");
    expect(formatBpForSpan(2_500_000, 1e6)).toContain("million");
    expect(formatBpForSpan(2_500, 1e4)).toContain("thousand");
  });

  it("adds decimals as the span narrows, and trims noise", () => {
    expect(formatBpForSpan(2_000_000, 2_000_000)).toBe("2 million years ago");
    expect(formatBpForSpan(2_340_000, 20_000)).toBe("2.34 million years ago");
    // A round number must survive trimming intact.
    expect(formatBpForSpan(100_000, 100_000)).toBe("100 thousand years ago");
  });

  it("switches to calendar years once zoomed past a span of 2000", () => {
    expect(formatBpForSpan(4_000, 100)).toBe("1975 BCE");
    expect(formatBpForSpan(57, 100)).toBe("1969 CE");
  });

  it("rounds fractional years, which viewport edges always produce", () => {
    expect(formatBpForSpan(522.3637, 541)).toBe("1504 CE");
  });

  it("distinguishes the two ends at every zoom level", () => {
    // Walk every zoom level at a few depths; the readout must never repeat.
    // Below a ~2-year span the screen genuinely covers one calendar year, so
    // both ends naming it is correct rather than a collapse.
    for (const bp of [T_TOTAL, 500_000_000, 2_000_000, 50_000, 3_000, 200]) {
      for (let z = 1; z <= 33; z++) {
        const span = spanForZoom(z);
        if (span < 2) continue;
        const bottom = Math.max(0, bp - span);
        if (bottom <= 0) continue;
        expect(formatBpForSpan(bp, span)).not.toBe(
          formatBpForSpan(bottom, span),
        );
      }
    }
  });
});
