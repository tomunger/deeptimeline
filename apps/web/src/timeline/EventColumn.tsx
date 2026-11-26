import type { CSSProperties } from "react";
import { DRAW_PAD, eventBpRange, formatEventTime } from "@dtl/shared";
import type { Category, PlacedMode } from "@dtl/shared";
import type { ColumnLayout } from "./eventLayout";
import { CATEGORY_META } from "./eventLayout";
import type { Viewport } from "./useViewport";

/** Rendered line height of .event-range-label, in px (10px * 1.2). Used to
 * decide how many lines of label a bar is tall enough to wrap onto. */
const LABEL_LINE_PX = 12;

/**
 * Width is allocated to the bar stack by need, and the marker stack takes
 * whatever is left. The two stacks are not equally sensitive to it: a bar is
 * read as a coloured extent and its label wraps onto as many lines as it has
 * room for, while a marker is a one-line chip whose name ellipsizes, so the
 * same pixel buys more legibility on the marker side. Splitting the column in
 * proportion to track counts gets this backwards — it hands the extra width to
 * whichever stack is deeper, which is usually the bars.
 *
 * `BAR_TRACK_PCT` is one bar track's share; `MAX_BAR_PCT` stops a deep bar
 * stack from squeezing the markers, and so is also the markers' guaranteed
 * floor. The figure is measured, not guessed: on the ~320px columns of a
 * 1440px window it gives a bar track 69px, and below ~63px the shortest bars
 * start clipping their wrapped labels. A column with one bar track then leaves
 * its markers 250px instead of the 160px the old proportional split gave.
 */
const BAR_TRACK_PCT = 22;
const MAX_BAR_PCT = 50;

export function EventColumn({
  category,
  layout,
  vp,
  selectedId,
  onSelect,
}: {
  category: Category;
  layout: ColumnLayout;
  vp: Viewport;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const meta = CATEGORY_META[category];
  const { barTracks, markerTracks } = layout;

  // Split the column between the two stacks so a marker can never land on top
  // of a bar. Markers take the axis-facing side, keeping the old look.
  const barPct =
    barTracks === 0
      ? 0
      : markerTracks === 0
        ? 100
        : Math.min(MAX_BAR_PCT, barTracks * BAR_TRACK_PCT);
  const markerPct = 100 - barPct;
  const markerTrackPct = markerTracks ? markerPct / markerTracks : 0;
  const barTrackPct = barTracks ? barPct / barTracks : 0;

  /** Horizontal box for a track, measured inward from the axis-facing edge. */
  function trackBox(mode: PlacedMode, track: number) {
    const widthPct = mode === "marker" ? markerTrackPct : barTrackPct;
    const offset =
      mode === "marker"
        ? track * markerTrackPct
        : markerPct + track * barTrackPct;
    // side-left columns sit left of the axis, so their axis edge is on the
    // right and offsets count leftward from 100%.
    const leftPct =
      meta.side === "left" ? 100 - offset - widthPct : offset;
    return { left: `${leftPct}%`, width: `${widthPct}%` };
  }

  return (
    <div className={`event-column side-${meta.side}`}>
      <span className="col-header">{meta.label}</span>

      {layout.placed.map((p) => {
        const box = trackBox(p.mode, p.track);
        const selected = selectedId === p.event.id;
        const title = `${p.event.name} (${formatEventTime(p.event)})`;

        if (p.mode === "marker") {
          return (
            <div
              key={p.event.id}
              className={`event-point${selected ? " selected" : ""}`}
              style={{ top: p.anchorY, borderColor: meta.color, ...box }}
              title={title}
              onClick={() => onSelect(p.event.id)}
            >
              <span className="event-dot" style={{ background: meta.color }} />
              <span className="event-name">{p.event.name}</span>
            </div>
          );
        }

        // Clamp the drawn bar to the viewport (plus a small pad). A long range
        // zoomed into can be tens of millions of px tall — beyond the browser's
        // max element size — which makes the bar fail to render. The pad keeps
        // a bar that reaches an edge flush with it; packColumn places only bars
        // that reach the viewport proper, so the pad can never be all there is.
        const drawTop = Math.max(p.topY, -DRAW_PAD);
        const drawBottom = Math.min(p.bottomY, vp.height + DRAW_PAD);
        if (drawBottom <= drawTop) return null; // fully outside the viewport
        // Keep the label in the bar's visible slice so a bar taller than the
        // viewport stays identified instead of scrolling its name off.
        const visibleTop = Math.max(p.topY, 0);
        const visibleBottom = Math.min(p.bottomY, vp.height);
        const labelTop = (visibleTop + visibleBottom) / 2 - drawTop;
        // The label is centered in that visible slice, so the slice (less the
        // 1px border top and bottom) is the height budget: wrap onto as many
        // lines as fit, at least one.
        const labelLines = Math.max(
          1,
          Math.floor((visibleBottom - visibleTop - 2) / LABEL_LINE_PX),
        );
        return (
          <div
            key={p.event.id}
            className={`event-range${selected ? " selected" : ""}`}
            style={{
              top: drawTop,
              height: Math.max(2, drawBottom - drawTop),
              background: meta.color,
              ...box,
            }}
            title={title}
            onClick={() => onSelect(p.event.id)}
            onDoubleClick={() => {
              const { startBp, endBp } = eventBpRange(p.event);
              vp.focusBpRange(startBp, endBp);
            }}
          >
            <span
              className="event-range-label"
              style={
                { top: labelTop, "--label-lines": labelLines } as CSSProperties
              }
            >
              {p.event.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
