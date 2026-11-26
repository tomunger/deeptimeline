import { eventBpRange } from "./time.js";
import type { DtlEvent } from "./types.js";

/**
 * Which events to draw, and how.
 *
 * Three independent concerns, deliberately kept apart:
 *
 * 1. **Geometry** decides an event's *presentation*. An event drawn as a bar
 *    has to be tall enough for the bar to mean something, and short enough
 *    that its ends are findable; otherwise it becomes a point marker, or is
 *    dropped as unreadable wallpaper.
 * 2. **Priority** (`importance`, then duration) decides who wins when space is
 *    short. Importance is an ordering, *not* a zoom threshold: an event is
 *    never hidden merely for its tier, only for losing a contest for space.
 * 3. **Density** is the user's clutter knob, and is the only thing here they
 *    control directly.
 *
 * Bars and markers are packed into separate track stacks that the renderer
 * lays out side by side, so a marker can never be drawn on top of a bar.
 */

export type Density = "sparse" | "normal" | "dense" | "max";

/** How an event is drawn: a bar spanning its duration, or a point marker. */
export type PlacedMode = "bar" | "marker";

/**
 * Shortest a bar may be, in px — one 12px label line plus its 1px borders and
 * a little slack. An event whose true extent is shorter than this cannot show
 * its extent honestly, so it is drawn as a marker instead of being stretched.
 */
export const MIN_EXTENT_PX = 16;

/**
 * Tallest a bar may be, as a multiple of the viewport height. Past this both
 * ends are far off-screen and the bar is a featureless stripe; the geological
 * time scale column is what gives context at those scales.
 */
export const MAX_EXTENT_FRAC = 3;

/** Approximate marker height in px: one 11px line, its padding and borders. */
export const CARD_HEIGHT = 22;

/**
 * Slack (px) past the viewport edge that the renderer clamps a bar to, so a bar
 * reaching the edge is drawn flush with it rather than ending just short.
 */
export const DRAW_PAD = 8;

/**
 * Half a marker chip's drawn height. A chip renders shorter than the
 * CARD_HEIGHT box reserved for it here, so this -- not CARD_HEIGHT / 2 -- is
 * how far outside the viewport an anchor can sit and still show a pixel.
 */
export const MARKER_HALF_PX = 9;

export interface DensitySpec {
  /**
   * Slot inflation. Each slot grows by `(pitch - 1) * CARD_HEIGHT / 2` on both
   * sides, so a higher pitch forces more breathing room between neighbours.
   * Never below 1: labels must not overlap at any setting, so "show me more"
   * means more tracks, not tighter packing.
   */
  pitch: number;
  maxBarTracks: number;
  maxMarkerTracks: number;
}

/**
 * Why the densest setting is still capped.
 *
 * Tracks divide a column's *width*, so N tracks make each one 1/N of it. A
 * marker chip cannot shrink below its own chrome -- 2px of border plus 12px of
 * horizontal padding -- so once a track is narrower than that the chips spill
 * sideways into their neighbours, and well before that they are too narrow to
 * read. Uncapped, a crowded column opens a track per event: at 4.54 Gyr the
 * biological column wanted 33, about 10px each.
 *
 * So `max` means "as much as the column can show", not "every event". It is
 * still the setting that shows the most, and it is the only one that ever
 * drops an event the user might reasonably expect to see -- hence the name.
 * The figures below assume the ~320px columns of a 1440px window: markers are
 * guaranteed half the column (see MIN_MARKER_PCT in EventColumn), so 3 marker
 * tracks are ~53px each and 6 bar tracks ~27px.
 */

export const DENSITY: Record<Density, DensitySpec> = {
  sparse: { pitch: 1.6, maxBarTracks: 2, maxMarkerTracks: 1 },
  normal: { pitch: 1.25, maxBarTracks: 3, maxMarkerTracks: 2 },
  dense: { pitch: 1.0, maxBarTracks: 4, maxMarkerTracks: 2 },
  max: { pitch: 1.0, maxBarTracks: 6, maxMarkerTracks: 3 },
};

/** Coarsest to densest, for building a selector. */
export const DENSITY_ORDER: Density[] = ["sparse", "normal", "dense", "max"];

/** An event's duration in years. 0 for a point event. */
export function eventDurationYears(event: DtlEvent): number {
  const { startBp, endBp } = eventBpRange(event);
  return Math.abs(startBp - endBp);
}

/** An event placed in a column. */
export interface PlacedEvent {
  event: DtlEvent;
  mode: PlacedMode;
  /** Drawn extent. For a marker this is a CARD_HEIGHT box around `anchorY`. */
  topY: number;
  bottomY: number;
  /** True time: the midpoint of the event's extent. Never displaced. */
  anchorY: number;
  /** Index within this event's own stack (bars and markers count separately). */
  track: number;
}

export interface PackOptions {
  /** Viewport height in px. */
  height: number;
  pxPerYear: number;
  bpToY: (bp: number) => number;
  density?: Density;
}

export interface PackedColumn {
  placed: PlacedEvent[];
  /** Tracks actually used, which is what the renderer divides width by. */
  barTracks: number;
  markerTracks: number;
  /** Candidates that were on screen but lost the contest for space. */
  dropped: number;
}

interface Slot {
  top: number;
  bottom: number;
}

/**
 * First track with room for `slot`, opening a new one if needed and allowed.
 * Returns -1 when every track is taken and `max` forbids another. Tracks are
 * created on demand, so `tracks.length` is always the number actually in use.
 */
function placeIn(tracks: Slot[][], slot: Slot, max: number): number {
  for (let i = 0; i < tracks.length; i++) {
    const taken = tracks[i];
    const free = taken.every(
      (s) => slot.bottom <= s.top || slot.top >= s.bottom,
    );
    if (free) {
      taken.push(slot);
      return i;
    }
  }
  if (tracks.length >= max) return -1;
  tracks.push([slot]);
  return tracks.length - 1;
}

/**
 * Choose and position one column's events. Pure: `bpToY` is passed in rather
 * than a viewport, so this is testable without React.
 */
export function packColumn(
  events: DtlEvent[],
  { height, pxPerYear, bpToY, density = "normal" }: PackOptions,
): PackedColumn {
  const spec = DENSITY[density];
  const maxExtentPx = MAX_EXTENT_FRAC * height;
  const pad = ((spec.pitch - 1) * CARD_HEIGHT) / 2;

  interface Candidate extends PlacedEvent {
    slot: Slot;
    duration: number;
  }
  const candidates: Candidate[] = [];

  for (const event of events) {
    const { startBp, endBp } = eventBpRange(event);
    const duration = Math.abs(startBp - endBp);
    const extentPx = duration * pxPerYear;
    // Too tall to read as a bar, and too long to honestly reduce to a point.
    if (extentPx > maxExtentPx) continue;

    let mode: PlacedMode;
    let topY: number;
    let bottomY: number;
    let anchorY: number;
    if (extentPx >= MIN_EXTENT_PX) {
      mode = "bar";
      // startBp is the older boundary => smaller y (top).
      topY = bpToY(startBp);
      bottomY = bpToY(endBp);
      anchorY = (topY + bottomY) / 2;
    } else {
      mode = "marker";
      anchorY = bpToY((startBp + endBp) / 2);
      topY = anchorY - CARD_HEIGHT / 2;
      bottomY = anchorY + CARD_HEIGHT / 2;
    }

    // Place only what will actually paint. Anything the viewport clips away
    // entirely must not take a track: it would widen the stack and shift the
    // whole column to reserve room for nothing, and it could beat a visible
    // event of lower priority to the track it wastes. Note this tests the drawn
    // extent, not the padded slot, and for a marker the chip's real height
    // rather than the taller box reserved above for spacing.
    const visible =
      mode === "bar"
        ? bottomY > 0 && topY < height
        : anchorY > -MARKER_HALF_PX && anchorY < height + MARKER_HALF_PX;
    if (!visible) continue;
    const slot = { top: topY - pad, bottom: bottomY + pad };

    candidates.push({
      event,
      mode,
      topY,
      bottomY,
      anchorY,
      track: -1,
      slot,
      duration,
    });
  }

  // Priority order. Longer-first among equal tiers favours structural events
  // (a supercontinent over a brief excursion); id last so the result is stable.
  candidates.sort(
    (a, b) =>
      a.event.importance - b.event.importance ||
      b.duration - a.duration ||
      (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0),
  );

  const barTracks: Slot[][] = [];
  const markerTracks: Slot[][] = [];

  const placed: PlacedEvent[] = [];
  let dropped = 0;
  for (const c of candidates) {
    const bar = c.mode === "bar";
    const track = placeIn(
      bar ? barTracks : markerTracks,
      c.slot,
      bar ? spec.maxBarTracks : spec.maxMarkerTracks,
    );
    if (track < 0) {
      dropped++;
      continue;
    }
    placed.push({
      event: c.event,
      mode: c.mode,
      topY: c.topY,
      bottomY: c.bottomY,
      anchorY: c.anchorY,
      track,
    });
  }

  return {
    placed,
    barTracks: barTracks.length,
    markerTracks: markerTracks.length,
    dropped,
  };
}
