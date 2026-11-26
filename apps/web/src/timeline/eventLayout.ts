import {
  packColumn,
  type Category,
  type Density,
  type DtlEvent,
  type PlacedEvent,
  type TimePrecision,
} from "@dtl/shared";
import type { Viewport } from "./useViewport";

/** Comfortable visible span (years) when jumping to a point event, by how
 * precisely its time is known. Used so "jump to event" lands at a useful zoom
 * instead of the deepest level. */
const FOCUS_SPAN_BY_PRECISION: Record<TimePrecision, number> = {
  mya: 50_000_000,
  kya: 50_000,
  century: 2_000,
  decade: 300,
  year: 60,
  date: 6,
  datetime: 2,
};

export function focusSpanForPrecision(precision: TimePrecision): number {
  return FOCUS_SPAN_BY_PRECISION[precision];
}

export const CATEGORY_META: Record<
  Category,
  { label: string; color: string; side: "left" | "right" }
> = {
  cultural: { label: "Cultural", color: "#c9a0ff", side: "left" },
  biological: { label: "Biological", color: "#7fd1a6", side: "left" },
  geological: { label: "Geological", color: "#f0a868", side: "right" },
};

/** One column's chosen events, plus how many tracks each stack needs so the
 * renderer can divide the column's width between bars and markers. */
export interface ColumnLayout {
  placed: PlacedEvent[];
  barTracks: number;
  markerTracks: number;
}

/**
 * Choose and position one category's events for the current viewport. All of
 * the selection logic lives in `packColumn` (@dtl/shared) so it can be unit
 * tested; this only adapts the viewport to its arguments.
 */
export function layoutColumn(
  events: DtlEvent[],
  vp: Viewport,
  density: Density,
): ColumnLayout {
  const { placed, barTracks, markerTracks } = packColumn(events, {
    height: vp.height,
    pxPerYear: vp.pxPerYear,
    bpToY: vp.bpToY,
    density,
  });
  return { placed, barTracks, markerTracks };
}
