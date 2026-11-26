import { describe, it, expect } from "vitest";
import {
  CARD_HEIGHT,
  DRAW_PAD,
  MARKER_HALF_PX,
  DENSITY,
  DENSITY_ORDER,
  MAX_EXTENT_FRAC,
  MIN_EXTENT_PX,
  eventDurationYears,
  packColumn,
  type Density,
  type PlacedEvent,
} from "./visibility.js";
import { PRESENT_YEAR } from "./time.js";
import type { DtlEvent } from "./types.js";

const HEIGHT = 800;

/** An event `yearsAgo` back, lasting `duration` years (0 => point event). */
function ev(
  id: string,
  yearsAgo: number,
  duration: number,
  importance = 1,
): DtlEvent {
  const startYear = PRESENT_YEAR - yearsAgo;
  return {
    id,
    name: id,
    category: "geological",
    startYear,
    endYear: duration > 0 ? startYear + duration : null,
    precision: "mya",
    importance,
  };
}

/**
 * Pack against a viewport showing `span` years, oldest at the top, with the
 * whole span exactly filling HEIGHT px. Mirrors useViewport's geometry.
 */
function pack(events: DtlEvent[], span: number, density: Density = "normal") {
  const pxPerYear = HEIGHT / span;
  return packColumn(events, {
    height: HEIGHT,
    pxPerYear,
    bpToY: (bp) => (span - bp) * pxPerYear,
    density,
  });
}

const byId = (placed: PlacedEvent[]) =>
  Object.fromEntries(placed.map((p) => [p.event.id, p]));

describe("eventDurationYears", () => {
  it("is 0 for a point event and the extent for a range", () => {
    expect(eventDurationYears(ev("p", 1_000_000, 0))).toBe(0);
    expect(eventDurationYears(ev("r", 1_000_000, 250_000))).toBe(250_000);
  });
});

describe("presentation mode", () => {
  const span = 1_000_000; // 1 Myr over 800px => 1250 years per px

  it("draws a bar once the true extent reaches MIN_EXTENT_PX", () => {
    // 17px and 15px worth of duration, straddling the 16px threshold.
    const over = (MIN_EXTENT_PX + 1) * (span / HEIGHT);
    const under = (MIN_EXTENT_PX - 1) * (span / HEIGHT);
    const { placed } = pack(
      [ev("over", 500_000, over), ev("under", 400_000, under)],
      span,
    );
    const m = byId(placed);
    expect(m.over.mode).toBe("bar");
    expect(m.under.mode).toBe("marker");
  });

  it("never stretches a bar: a bar's extent is its true extent", () => {
    const duration = 100_000; // 80px at this span
    const { placed } = pack([ev("r", 500_000, duration)], span);
    const r = placed[0];
    expect(r.mode).toBe("bar");
    expect(r.bottomY - r.topY).toBeCloseTo(duration * (HEIGHT / span), 6);
  });

  it("gives a marker a CARD_HEIGHT box centred on its true time", () => {
    const { placed } = pack([ev("p", 500_000, 0)], span);
    const p = placed[0];
    expect(p.mode).toBe("marker");
    expect(p.bottomY - p.topY).toBeCloseTo(CARD_HEIGHT, 6);
    expect(p.anchorY).toBeCloseTo((p.topY + p.bottomY) / 2, 6);
  });

  it("hides an event taller than MAX_EXTENT_FRAC screens", () => {
    // A 1 Gyr event: visible while the span is wide, gone once zoomed in.
    const long = [ev("boring", 1_800_000_000, 1_000_000_000)];
    expect(pack(long, 1_000_000_000).placed).toHaveLength(1);
    const tooDeep = 1_000_000_000 / (MAX_EXTENT_FRAC + 1);
    expect(pack(long, tooDeep).placed).toHaveLength(0);
  });

  it("culls events outside the viewport", () => {
    // Well above the top of a window covering [0, 1 Myr] BP.
    const { placed } = pack([ev("far", 50_000_000, 0)], 1_000_000);
    expect(placed).toHaveLength(0);
  });
});

describe("bars and markers cannot collide", () => {
  it("packs an overlapping bar and marker into separate stacks", () => {
    // The Pangaea / Permian-Triassic case: a point event inside a long range.
    const pangaea = ev("pangaea", 335_000_000, 135_000_000);
    const pt = ev("permian-triassic", 251_900_000, 0);
    const { placed, barTracks, markerTracks } = pack(
      [pangaea, pt],
      280_000_000,
    );
    const m = byId(placed);
    expect(m.pangaea.mode).toBe("bar");
    expect(m["permian-triassic"].mode).toBe("marker");
    // Both placed, each the only occupant of its own stack's first track.
    expect(placed).toHaveLength(2);
    expect(barTracks).toBe(1);
    expect(markerTracks).toBe(1);
    expect(m.pangaea.track).toBe(0);
    expect(m["permian-triassic"].track).toBe(0);
    // And the marker really is inside the bar, i.e. they would have overlapped.
    expect(m["permian-triassic"].anchorY).toBeGreaterThan(m.pangaea.topY);
    expect(m["permian-triassic"].anchorY).toBeLessThan(m.pangaea.bottomY);
  });
});

describe("priority", () => {
  it("never drops a candidate while a less important one is placed", () => {
    // Ten coincident markers across four tiers, far more than any stack holds.
    const events = Array.from({ length: 10 }, (_, i) =>
      ev(`e${i}`, 500_000 + i * 200, 0, (i % 4) + 1),
    );
    const { placed, dropped } = pack(events, 1_000_000);
    expect(dropped).toBeGreaterThan(0);
    const worstPlaced = Math.max(...placed.map((p) => p.event.importance));
    const droppedIds = new Set(placed.map((p) => p.event.id));
    const bestDropped = Math.min(
      ...events
        .filter((e) => !droppedIds.has(e.id))
        .map((e) => e.importance),
    );
    expect(worstPlaced).toBeLessThanOrEqual(bestDropped);
  });

  it("prefers the longer event among equal tiers", () => {
    // Two same-tier bars overlapping in time, one track available.
    const long = ev("long", 400_000_000, 300_000_000, 3);
    const short = ev("short", 300_000_000, 100_000_000, 3);
    const { placed } = pack([long, short], 500_000_000, "sparse");
    expect(placed.map((p) => p.event.id)).toContain("long");
  });

  it("is stable regardless of input order", () => {
    const events = Array.from({ length: 12 }, (_, i) =>
      ev(`e${i}`, 500_000 + i * 150, 0, (i % 3) + 1),
    );
    const a = pack(events, 1_000_000).placed.map((p) => p.event.id);
    const b = pack([...events].reverse(), 1_000_000).placed.map(
      (p) => p.event.id,
    );
    expect(b).toEqual(a);
  });
});

describe("density", () => {
  // A crowded column: 30 markers and 8 overlapping bars in one screen.
  const crowded = [
    ...Array.from({ length: 30 }, (_, i) =>
      ev(`p${i}`, 400_000_000 + i * 2_000_000, 0, (i % 4) + 1),
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      ev(`r${i}`, 420_000_000 + i * 5_000_000, 60_000_000, (i % 3) + 1),
    ),
  ];

  it("shows more as it rises", () => {
    const counts = DENSITY_ORDER.map(
      (d) => pack(crowded, 500_000_000, d).placed.length,
    );
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1]);
    }
    // And it actually makes a difference at the extremes.
    expect(counts[counts.length - 1]).toBeGreaterThan(counts[0]);
  });

  it("only ever adds events, never swaps one out for another", () => {
    let prev = new Set(
      pack(crowded, 500_000_000, DENSITY_ORDER[0]).placed.map(
        (p) => p.event.id,
      ),
    );
    for (const d of DENSITY_ORDER.slice(1)) {
      const next = new Set(
        pack(crowded, 500_000_000, d).placed.map((p) => p.event.id),
      );
      for (const id of prev) expect(next).toContain(id);
      prev = next;
    }
  });

  it("reports only the tracks it actually used", () => {
    const { barTracks, markerTracks } = pack(
      [ev("a", 400_000_000, 100_000_000), ev("b", 300_000_000, 0)],
      500_000_000,
      "max",
    );
    expect(barTracks).toBe(1);
    expect(markerTracks).toBe(1);
  });
});

describe("no event is hidden for its tier alone", () => {
  it("places a low-importance long event the old rule gated to zoom 9", () => {
    // Kenorland: 620 Myr, importance 3, alone in its column.
    const kenorland = ev("kenorland", 2_720_000_000, 620_000_000, 3);
    const { placed } = pack([kenorland], 4_540_000_000);
    expect(placed).toHaveLength(1);
    expect(placed[0].mode).toBe("bar");
  });
});

describe("tracks are only spent on events that will be drawn", () => {
  // The renderer clips to +/- DRAW_PAD. An event outside that band must not be
  // placed: it would reserve a track, shift the column, and draw nothing.
  const span = 1_000_000;
  const pxPerYear = HEIGHT / span;

  it("culls an event that would be clipped away entirely", () => {
    // Sits 30px above the top of the viewport — inside the old 40px cull pad.
    const aboveBy = 30 / pxPerYear;
    const { placed, barTracks, markerTracks } = pack(
      [ev("ghost", span + aboveBy, 0)],
      span,
    );
    expect(placed).toHaveLength(0);
    expect(barTracks).toBe(0);
    expect(markerTracks).toBe(0);
  });

  it("keeps an event only partly scrolled out", () => {
    // Half a card above the top edge: still visible, still drawn.
    const { placed } = pack(
      [ev("edge", span + (CARD_HEIGHT / 4 - DRAW_PAD) / pxPerYear, 0)],
      span,
    );
    expect(placed).toHaveLength(1);
  });

  it("culls a marker whose chip falls outside, though its box does not", () => {
    // The spacing box is CARD_HEIGHT tall, but the chip is drawn centred on the
    // anchor and is shorter than that, so a marker anchored this far below the
    // edge is clipped away entirely even though its box still overlaps it.
    const belowBy = (MARKER_HALF_PX + 2) / pxPerYear;
    const { placed, markerTracks } = pack([ev("under", -belowBy, 0)], span);
    expect(placed).toHaveLength(0);
    expect(markerTracks).toBe(0);
  });

  it("keeps a marker whose chip is still half on screen", () => {
    const belowBy = (MARKER_HALF_PX - 2) / pxPerYear;
    const { placed } = pack([ev("just-in", -belowBy, 0)], span);
    expect(placed).toHaveLength(1);
  });

  it("culls a bar that ends inside the renderer's clamp band", () => {
    // A 100px bar whose lower end stops 6px above the viewport: the renderer
    // would clamp it into the DRAW_PAD slack and draw a stub there, which the
    // viewport then clips away, so it must not take a track.
    const duration = 100 / pxPerYear;
    const { placed, barTracks } = pack(
      [ev("edge-bar", span + 6 / pxPerYear + duration, duration)],
      span,
    );
    expect(DRAW_PAD).toBeGreaterThan(6); // the old rule would have kept it
    expect(placed).toHaveLength(0);
    expect(barTracks).toBe(0);
  });

  it("keeps a bar whose lower end has reached the viewport", () => {
    const duration = 100 / pxPerYear;
    const { placed } = pack(
      [ev("edge-bar", span - 6 / pxPerYear + duration, duration)],
      span,
    );
    expect(placed).toHaveLength(1);
    expect(placed[0].mode).toBe("bar");
  });

  it("does not let an undrawn event displace a visible one", () => {
    // A high-importance ghost above the viewport and a visible lower-tier
    // event: with one marker track, the ghost must not win it.
    const ghost = ev("ghost", span + 30 / pxPerYear, 0, 1);
    const real = ev("real", span / 2, 0, 4);
    const { placed } = pack([ghost, real], span, "sparse");
    expect(placed.map((p) => p.event.id)).toEqual(["real"]);
  });
});

describe("the 'max' density", () => {
  // 40 events stacked within a few px of each other.
  const crowded = Array.from({ length: 40 }, (_, i) =>
    ev(`e${i}`, 500_000 + i * 50, 0, (i % 4) + 1),
  );

  it("never opens more tracks than a column can show legibly", () => {
    const { barTracks, markerTracks } = pack(crowded, 1_000_000, "max");
    expect(markerTracks).toBeLessThanOrEqual(DENSITY.max.maxMarkerTracks);
    expect(barTracks).toBeLessThanOrEqual(DENSITY.max.maxBarTracks);
  });

  it("shows more than 'dense' does, and drops the rest", () => {
    const max = pack(crowded, 1_000_000, "max");
    const dense = pack(crowded, 1_000_000, "dense");
    expect(max.placed.length).toBeGreaterThan(dense.placed.length);
    // Capping means events are dropped again -- deliberately, and this is the
    // only setting where the count can fall short of what is on the axis.
    expect(max.dropped).toBe(crowded.length - max.placed.length);
  });

  it("spends its tracks on the most important events", () => {
    const { placed } = pack(crowded, 1_000_000, "max");
    const shown = new Set(placed.map((p) => p.event.id));
    const worstShown = Math.max(...placed.map((p) => p.event.importance));
    for (const e of crowded) {
      if (e.importance < worstShown) expect(shown).toContain(e.id);
    }
  });
});
