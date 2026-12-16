import { useMemo, useState } from "react";

import type { CatalogObject } from "../../services/planner/plannerService";
import { formatDuration } from "../../utils/format";
import {
  ATLAS_HEIGHT,
  ATLAS_WIDTH,
  AtlasTarget,
  CONSTELLATION_COUNT,
  CONSTELLATION_NAMES,
  atlasPoint,
  constellationFigures,
  coverage,
  ideasFor,
} from "./skyAtlasData";

interface Props {
  catalog: readonly CatalogObject[];
  targets: readonly AtlasTarget[];
  onOpenTarget?: (key: string) => void;
}

const figures = constellationFigures();
const RA_LINES = Array.from({ length: 12 }, (_, i) => i * 2);
const DEC_LINES = [-60, -30, 0, 30, 60];

export function SkyAtlas({ catalog, targets, onOpenTarget }: Props) {
  const covered = useMemo(() => coverage(catalog, targets), [catalog, targets]);
  const coveredIds = useMemo(() => new Set(covered.constellations.map((c) => c.id)), [covered]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const selectedId = chosen ?? covered.constellations[0]?.id ?? null;
  const selected = covered.constellations.find((c) => c.id === selectedId);
  const ideas = useMemo(
    () => (selectedId ? ideasFor(selectedId, catalog, covered.placed) : []),
    [selectedId, catalog, covered.placed],
  );
  const totalSeconds = covered.placed.reduce((sum, t) => sum + t.seconds, 0);
  const hoveredTarget = covered.placed.find((t) => t.key === hovered);

  return (
    <div className="sky-atlas">
      <div className="sky-atlas-stats">
        <div><strong>{covered.constellations.length}</strong><span>of {CONSTELLATION_COUNT} constellations</span></div>
        <div><strong>{covered.placed.length}</strong><span>targets on the map</span></div>
        <div><strong>{totalSeconds > 0 ? formatDuration(totalSeconds) : "n/a"}</strong><span>integration</span></div>
        {covered.unplaced.length > 0 && (
          <div title={covered.unplaced.map((t) => t.name).join(", ")}>
            <strong>{covered.unplaced.length}</strong><span>not in the catalogue</span>
          </div>
        )}
      </div>

      <div className="sky-atlas-body">
        <div className="sky-atlas-map">
          <svg viewBox={`0 0 ${ATLAS_WIDTH} ${ATLAS_HEIGHT}`} role="img"
            aria-label={`Sky map: ${covered.constellations.length} of ${CONSTELLATION_COUNT} constellations hold a target`}>
            <rect className="sky-atlas-bg" width={ATLAS_WIDTH} height={ATLAS_HEIGHT} />
            {RA_LINES.map((ra) => {
              const { x } = atlasPoint(ra, 0);
              return (
                <g key={`ra${ra}`}>
                  <line className="sky-atlas-grid" x1={x} x2={x} y1={0} y2={ATLAS_HEIGHT} />
                  <text className="sky-atlas-axis" x={x - 4} y={ATLAS_HEIGHT - 8} textAnchor="end">{ra}h</text>
                </g>
              );
            })}
            {DEC_LINES.map((dec) => {
              const { y } = atlasPoint(0, dec);
              return (
                <g key={`dec${dec}`}>
                  <line className={`sky-atlas-grid ${dec === 0 ? "sky-atlas-equator" : ""}`} x1={0} x2={ATLAS_WIDTH} y1={y} y2={y} />
                  <text className="sky-atlas-axis" x={6} y={y - 4}>{dec > 0 ? `+${dec}` : dec}°</text>
                </g>
              );
            })}

            {figures.map((f) => {
              const state = f.id === selectedId ? "selected" : coveredIds.has(f.id) ? "covered" : "";
              return (
                <g key={f.id} className={`sky-atlas-figure ${state}`} onClick={() => setChosen(f.id)}>
                  <path className="sky-atlas-hit" d={f.path} />
                  <path className="sky-atlas-line" d={f.path} />
                  <text className="sky-atlas-label" x={f.label.x} y={f.label.y} textAnchor="middle">{f.name}</text>
                </g>
              );
            })}

            {covered.placed.map((t) => {
              const p = atlasPoint(t.object.ra_hours, t.object.dec_degrees);
              const hours = t.seconds / 3600;
              const under = t.goalHours > 0 && hours < t.goalHours;
              return (
                <g key={t.key} className="sky-atlas-target"
                  onMouseEnter={() => setHovered(t.key)} onMouseLeave={() => setHovered(null)}
                  onClick={() => onOpenTarget?.(t.key)}>
                  {under && <circle className="sky-atlas-under" cx={p.x} cy={p.y} r={10} />}
                  <circle className="sky-atlas-dot" cx={p.x} cy={p.y} r={3.5 + Math.min(5, hours)} />
                  <circle cx={p.x} cy={p.y} r={12} fill="transparent" />
                  <title>{`${t.name}${t.seconds > 0 ? `: ${formatDuration(t.seconds)}` : ""}`}</title>
                </g>
              );
            })}
            {hoveredTarget && (() => {
              const p = atlasPoint(hoveredTarget.object.ra_hours, hoveredTarget.object.dec_degrees);
              return <text className="sky-atlas-name" x={p.x} y={p.y - 14} textAnchor="middle">{hoveredTarget.name}</text>;
            })()}
          </svg>
          <p className="muted sky-atlas-legend">
            The whole sky, north up and right ascension increasing to the left. Green dots are your
            targets (larger means more integration); an amber ring means below goal. Click a constellation
            to see what you shot there and what else it offers.
          </p>
        </div>

        <aside className="sky-atlas-panel">
          {selectedId ? (
            <>
              <h3>{CONSTELLATION_NAMES[selectedId] ?? selectedId}</h3>
              <p className="muted">
                {selected
                  ? `${selected.targets.length} target${selected.targets.length === 1 ? "" : "s"}${selected.seconds > 0 ? ` / ${formatDuration(selected.seconds)}` : ""}`
                  : "Nothing photographed here yet."}
              </p>
              {selected && (
                <ul className="sky-atlas-list">
                  {selected.targets.map((t) => (
                    <li key={t.key}>
                      <button type="button" onClick={() => onOpenTarget?.(t.key)}>
                        <span>{t.name}</span>
                        <small>{t.seconds > 0 ? formatDuration(t.seconds) : "no integration"}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {ideas.length > 0 && (
                <>
                  <h4>Also in {CONSTELLATION_NAMES[selectedId] ?? selectedId}</h4>
                  <ul className="sky-atlas-list sky-atlas-ideas">
                    {ideas.map((o) => (
                      <li key={o.name}>
                        <span>{o.name}{o.common_name ? ` ${o.common_name}` : ""}</span>
                        <small>{o.kind} / mag {o.magnitude?.toFixed(1)}</small>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <p className="muted">Add targets to your library to see them on the sky.</p>
          )}
        </aside>
      </div>

      {covered.constellations.length > 0 && (
        <div className="sky-atlas-chips" aria-label="Constellations with targets">
          {covered.constellations.map((c) => (
            <button key={c.id} type="button"
              className={`close-button ${c.id === selectedId ? "chip-active" : ""}`}
              aria-pressed={c.id === selectedId}
              onClick={() => setChosen(c.id)}>
              {c.name} <small>{c.targets.length}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
