import { useEffect, useMemo, useState } from "react";

import { notify } from "../components/toast";
import { DatePicker } from "../components/DatePicker";
import { CalendarHeatmap } from "../components/CalendarHeatmap";
import { Lightbox } from "../components/Lightbox";
import { PageHeader } from "../components/PageHeader";
import { SessionDetail } from "../components/sessions/SessionDetail";
import { PlannedSessions, usePlannedSessions } from "../components/sessions/PlannedSessions";
import { IntegrationTotals } from "../components/sessions/IntegrationTotals";
import { usePersisted } from "../hooks/usePersisted";
import { usePhotoThumbnails } from "../hooks/useLibraryPhotos";
import { LibraryIntent, useIntent } from "../navigation";
import { getPhotos } from "../services/photoService";
import { getTargets, Target } from "../services/targetService";
import { Gear, listGear } from "../services/gearService";
import { getSettings } from "../services/astronomy/eventService";
import {
  frameImportMessage,
  getIntegrationTotals,
  groupSessions,
  importFrames,
  importScopeFolder,
  getLastScopeFolder,
  integrationSeconds,
  IntegrationRow,
  listSessions,
  openSession,
  Session,
  StoredSession,
  streaks,
  tonightKey,
  updateSession,
} from "../services/sessionService";
import { moonStatus } from "../components/timeline/moon";
import { formatDuration } from "../utils/format";
import { Photo } from "../types/photo";

// A night from photos, from imported subs, or both. Subs give the more exact integration.
export interface NightRow extends Session {
  stored: StoredSession | null;
}

export function mergeNights(photoNights: Session[], stored: StoredSession[]): NightRow[] {
  const rows = new Map<string, NightRow>(photoNights.map((s) => [s.night, { ...s, stored: null }]));

  for (const s of stored) {
    const existing = rows.get(s.night);

    if (existing) {
      rows.set(s.night, { ...existing, stored: s, seconds: s.light_seconds > 0 ? s.light_seconds : existing.seconds });
      continue;
    }

    const [y, m, d] = s.night.split("-").map(Number);
    const moon = moonStatus(new Date(y, m - 1, d + 1));

    rows.set(s.night, {
      night: s.night,
      date: new Date(y, m - 1, d),
      photos: [],
      targets: [],
      equipment: [],
      seconds: s.light_seconds,
      moonName: moon.name,
      moonIllumination: moon.illumination,
      stored: s,
    });
  }

  return [...rows.values()].sort((a, b) => b.night.localeCompare(a.night));
}

export function SessionsPage({ intent = null }: { intent?: LibraryIntent | null } = {}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [stored, setStored] = useState<StoredSession[]>([]);
  const [gear, setGear] = useState<Gear[]>([]);
  const [totals, setTotals] = useState<IntegrationRow[]>([]);
  const [home, setHome] = useState<{ latitude: number; longitude: number } | null>(null);
  const [openNight, setOpenNight] = usePersisted<string | null>("sessionOpen", null);
  const [planned, setPlanned] = usePlannedSessions();
  const [importing, setImporting] = useState(false);
  const [importNight, setImportNight] = useState<string | null>(null);
  const [lastScopeFolder, setLastScopeFolder] = useState("");

  useEffect(() => {
    getLastScopeFolder().then(setLastScopeFolder).catch(() => setLastScopeFolder(""));
  }, []);
  const [lightbox, setLightbox] = useState<{ list: Photo[]; index: number } | null>(null);

  useIntent("sessions", intent, (i) => {
    if (i.night) setOpenNight(i.night);
    if (i.importScope) void runScopeImport(false);
  });

  async function reload() {
    const [s, t, g] = await Promise.all([listSessions(), getIntegrationTotals(), listGear()]);

    setStored(s);
    setTotals(t);
    setGear(g);
  }

  useEffect(() => {
    Promise.all([getPhotos(), getTargets()])
      .then(([p, t]) => {
        setPhotos(p);
        setTargets(t);
      })
      .catch((e) => notify(String(e), "error"));
    reload().catch((e) => notify(String(e), "error"));
    getSettings()
      .then((s) => {
        const latitude = parseFloat(s.latitude);
        const longitude = parseFloat(s.longitude);

        if (Number.isFinite(latitude) && Number.isFinite(longitude)) setHome({ latitude, longitude });
      })
      .catch(() => {});
  }, []);

  const photoNights = useMemo(() => groupSessions(photos), [photos]);
  const nights = useMemo(() => mergeNights(photoNights, stored), [photoNights, stored]);
  const totalSeconds = nights.reduce((sum, s) => sum + s.seconds, 0);

  const open = openNight ? nights.find((n) => n.night === openNight) ?? null : null;
  // Previews for the open night's photos and its final image only.
  const finalId = open?.stored?.final_photo_id;
  const shown = useMemo(
    () => (open ? photos.filter((p) => p.id === finalId || open.photos.some((x) => x.id === p.id)) : []),
    [open?.night, finalId, photos],
  );
  const thumbs = usePhotoThumbnails(shown);

  const perYear = useMemo(() => {
    const years = new Map<number, number>();

    for (const s of nights) years.set(s.date.getFullYear(), (years.get(s.date.getFullYear()) ?? 0) + s.seconds);

    return [...years.entries()].sort((a, b) => b[0] - a[0]);
  }, [nights]);

  const photoHours = useMemo(() => {
    const byTarget = new Map<string, Photo[]>();

    for (const p of photos) if (p.target_id) byTarget.set(p.target_id, [...(byTarget.get(p.target_id) ?? []), p]);

    return new Map([...byTarget.entries()].map(([id, list]) => [id, integrationSeconds(list) / 3600]));
  }, [photos]);

  async function runImport(mode: "files" | "folder", night?: string) {
    setImporting(true);
    setImportNight(null);

    try {
      const report = await importFrames(mode, night);

      if (!report) return;

      notify(frameImportMessage(report), report.failed > 0 && report.added === 0 ? "error" : "success");

      if (report.problems.length > 0) console.warn("Frames not imported:", report.problems);

      await reload();
      if (report.nights.length === 1) setOpenNight(report.nights[0]);
    } catch (e) {
      notify(String(e), "error");
    } finally {
      setImporting(false);
    }
  }

  async function runScopeImport(again: boolean) {
    setImporting(true);
    setImportNight(null);

    try {
      const result = await importScopeFolder(again);

      if (!result) return;

      const { report, scope, stacked_skipped } = result;
      const name = scope === "seestar" ? "Seestar" : "DWARF";
      const stacked = stacked_skipped > 0 ? `, left out ${stacked_skipped} stacked result${stacked_skipped === 1 ? "" : "s"}` : "";

      notify(`${name}: ${frameImportMessage(report)}${stacked}`, report.failed > 0 && report.added === 0 ? "error" : "success");
      if (report.problems.length > 0) console.warn("Frames not imported:", report.problems);

      setLastScopeFolder(result.folder);
      await reload();
      if (report.nights.length === 1) setOpenNight(report.nights[0]);
    } catch (e) {
      notify(String(e), "error");
    } finally {
      setImporting(false);
    }
  }

  async function rate(row: NightRow, rating: number) {
    try {
      const session = row.stored ?? (await openSession(row.night));

      await updateSession(session.id, {
        location_name: session.location_name,
        latitude: session.latitude,
        longitude: session.longitude,
        notes: session.notes,
        seeing: session.seeing,
        rating,
        final_photo_id: session.final_photo_id,
        gear_ids: session.gear_ids,
      });
      await reload();
    } catch (e) {
      notify(String(e), "error");
    }
  }

  const header = (
    <PageHeader
      title="Sessions"
      subtitle="Every night out: subs per filter, conditions, gear and the image it led to."
      actions={
        <div className="import-menu">
          <button className="import-button" disabled={importing} onClick={() => runImport("folder")} title="A folder of FITS or XISF subs, any number of nights">
            {importing ? "Reading headers..." : "Import subs folder"}
          </button>
          <button className="import-button secondary" disabled={importing} onClick={() => runImport("files")}>Import files</button>
          <button className="import-button secondary" disabled={importing} onClick={() => runScopeImport(false)} title="A Seestar S50/S30 or DWARF II/3 card, drive or copied folder: sessions, targets and gear are made for you">
            Import smart scope...
          </button>
          {lastScopeFolder && (
            <button className="import-button secondary" disabled={importing} onClick={() => runScopeImport(true)} title={`Read ${lastScopeFolder} again and add only new subs`}>
              Sync scope again
            </button>
          )}
          <button className="import-button secondary" disabled={importing} onClick={() => setImportNight(importNight ? null : tonightKey())}>
            Import a night...
          </button>
        </div>
      }
    />
  );

  const nightPicker = importNight !== null && (
    <div className="session-panel import-night">
      <p>Choose the night, then the folder that holds its subs. Every file in it is filed under that night, even without a date in its header.</p>
      <div className="plan-form">
        <DatePicker value={importNight} onChange={setImportNight} clearable={false} />
        <button className="save-button" disabled={!importNight || importing} onClick={() => runImport("folder", importNight)}>Choose folder</button>
        <button className="close-button" onClick={() => setImportNight(null)}>Cancel</button>
      </div>
    </div>
  );

  const lightboxView = lightbox && (
    <Lightbox
      photos={lightbox.list}
      targetNames={new Map()}
      index={lightbox.index}
      onIndex={(index) => setLightbox({ ...lightbox, index })}
      onClose={() => setLightbox(null)}
    />
  );

  if (openNight) {
    return (
      <div className="sessions-page">
        {lightboxView}
        {header}
        {nightPicker}
        <SessionDetail
          night={openNight}
          stored={open?.stored ?? null}
          photos={open?.photos ?? []}
          allPhotos={photos}
          gear={gear}
          images={thumbs.images}
          home={home}
          onBack={() => setOpenNight(null)}
          onChanged={reload}
          onOpenPhoto={(p) => {
            const list = open?.photos.some((x) => x.id === p.id) ? open.photos : [p];
            setLightbox({ list, index: list.findIndex((x) => x.id === p.id) });
          }}
        />
      </div>
    );
  }

  return (
    <div className="sessions-page">
      {header}
      {nightPicker}

      <PlannedSessions planned={planned} setPlanned={setPlanned} photos={photos} targets={targets} />

      {nights.length === 0 ? (
        <div className="empty-library">
          <h2>No sessions yet</h2>
          <p>
            Import a folder of FITS or XISF subs and each night becomes a session, with its integration per
            filter read from the headers. Photos with a capture date are grouped into nights too.
          </p>
        </div>
      ) : (
        <>
          <section className="session-panel">
            <h2>Calendar</h2>
            <CalendarHeatmap sessions={nights} planned={planned} photos={photos} onSelect={setOpenNight} />
          </section>

          <div className="stat-grid">
            <div className="stat-card"><span>Nights</span><strong>{nights.length}</strong></div>
            <div className="stat-card"><span>Total integration</span><strong>{formatDuration(totalSeconds)}</strong></div>
            <div className="stat-card">
              <span>Longest run</span>
              <strong>{streaks(nights)} {streaks(nights) === 1 ? "night" : "nights"}</strong>
            </div>
            {perYear.map(([year, seconds]) => (
              <div key={year} className="stat-card"><span>{year}</span><strong>{formatDuration(seconds)}</strong></div>
            ))}
          </div>

          <IntegrationTotals rows={totals} targets={targets} photoHours={photoHours} />

          <div className="session-list">
            {nights.map((s) => {
              const rating = s.stored?.rating ?? 0;
              const names = s.targets.length > 0 ? s.targets.join(", ") : s.stored?.light_count ? "Imported subs" : "Untargeted frames";

              return (
                <div
                  key={s.night}
                  id={`session-${s.night}`}
                  className="session-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpenNight(s.night)}
                  onKeyDown={(e) => e.key === "Enter" && setOpenNight(s.night)}
                >
                  <div className="session-date">
                    <strong>{s.date.getDate()}</strong>
                    <span>{s.date.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
                  </div>

                  <div className="session-main">
                    <h3>{names}</h3>

                    <div className="session-chips">
                      {s.photos.length > 0 && <span className="chip">{s.photos.length} {s.photos.length === 1 ? "photo" : "photos"}</span>}
                      {!!s.stored?.light_count && <span className="chip">{s.stored.light_count} subs</span>}
                      {s.seconds > 0 && <span className="chip">{formatDuration(s.seconds)}</span>}
                      <span className="chip">{s.moonName}, {s.moonIllumination}%</span>
                      {s.equipment.map((e) => <span key={e} className="chip chip-accent">{e}</span>)}
                    </div>

                    {s.stored?.notes && <p className="session-note">{s.stored.notes}</p>}
                  </div>

                  <div className="rating" onClick={(e) => e.stopPropagation()}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        className={`rate-star ${rating >= n ? "rate-star-on" : ""}`}
                        onClick={() => rate(s, rating === n ? 0 : n)}
                        aria-label={`Rate ${n}`}
                      >
                        {"★"}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
