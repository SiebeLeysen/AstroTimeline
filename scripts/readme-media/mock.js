(() => {
  // Seeded RNG for reproducible sample data.
  let s = 42; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const T = [
    ["M31","Andromeda Galaxy",[200,180,160],10.68,41.27,3.2],["M42","Orion Nebula",[230,90,140],83.82,-5.39,1.2],
    ["M45","Pleiades",[90,130,240],56.75,24.12,1.8],["NGC 7000","North America Nebula",[220,70,90],314.7,44.3,2.5],
    ["M33","Triangulum Galaxy",[170,170,210],23.46,30.66,1.0],["IC 1805","Heart Nebula",[230,80,110],38.2,61.45,2.0],
    ["M27","Dumbbell Nebula",[110,200,210],299.9,22.72,0.3],["NGC 6992","Eastern Veil Nebula",[120,190,230],313.9,31.7,1.5],
    ["M101","Pinwheel Galaxy",[180,190,230],210.8,54.35,0.5],["M81","Bode's Galaxy",[220,200,170],148.9,69.07,0.6],
  ];
  const photos = [], sessions = [];
  const start = new Date("2024-02-01T21:00:00Z").getTime(), end = new Date("2026-12-14T21:00:00Z").getTime();
  let id = 0;
  for (let t = start; t < end; t += 86400000 * (2 + Math.floor(rnd() * 9))) {
    const d = new Date(t); const m = d.getUTCMonth();
    if (m >= 5 && m <= 6 && rnd() < 0.7) continue; // short summer nights
    const night = d.toISOString().slice(0, 10);
    const n = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const tg = T[Math.floor(rnd() * T.length)]; const pid = "p" + (++id);
      const exp = [60, 120, 180, 300][Math.floor(rnd() * 4)], cnt = 20 + Math.floor(rnd() * 120);
      photos.push({ id: pid, file_path: `/sample/${tg[0].replace(/ /g,"")}_${night}_${k}.jpg`, capture_date: new Date(t + k * 3600000).toISOString(),
        target_name: tg[0], target_id: "t" + T.indexOf(tg), ra_deg: tg[3], dec_deg: tg[4], field_deg: 2.1,
        stage: ["stacked","processed","final"][Math.floor(rnd()*3)], exposure_seconds: exp, exposure_count: cnt,
        gear: ["William Optics RedCat 51", "ZWO ASI2600MC Pro"], location_name: "Backyard", metadata_status: "ok", imported_at: new Date(t+86400000).toISOString() });
    }
    sessions.push({ id: "s" + sessions.length, night, location_name: rnd() < .8 ? "Backyard" : "Dark site, Ardennes", latitude: 50.85, longitude: 4.35,
      notes: rnd() < .3 ? "Clear after midnight, some dew." : "", seeing: 1 + Math.floor(rnd()*5), rating: 2 + Math.floor(rnd()*4),
      final_photo_id: "p" + id, gear_ids: ["g1","g2","g3","g4"], sub_count: 120, light_count: 100, light_seconds: 100 * 120, weather: null });
  }
  const gear = [
    ["g1","telescope","William Optics RedCat 51",250,51],["g2","camera","ZWO ASI2600MC Pro",null,null],
    ["g3","mount","Sky-Watcher EQ6-R Pro",null,null],["g4","filter","Optolong L-eXtreme",null,null],
    ["g5","telescope","Seestar S50",250,50],["g6","accessory","ZWO ASIAIR Plus",null,null],
  ].map(([id,kind,name,fl,ap]) => ({ id, kind, name, notes: "", focal_length_mm: fl, aperture_mm: ap,
    sensor_width_mm: kind==="camera"?23.5:null, sensor_height_mm: kind==="camera"?15.7:null, pixel_size_um: kind==="camera"?3.76:null,
    header_names: [], retired: false, photo_count: 80 + Math.floor(rnd()*150), session_count: id === "g5" ? 12 : 40 + Math.floor(rnd()*60), sub_count: 4000 }));
  const ev = (id, kind, title, date, description) => ({ id, kind, title, date, description, source: "Computed locally (astronomy-engine)", has_time: true, visible: true, visibility_note: "" });
  const events = [
    ev("e1","meteor_shower","Geminids peak","2026-12-14T07:00:00Z","Up to 120 meteors per hour."),
    ev("e2","eclipse","Total lunar eclipse","2025-09-07T18:11:00Z","Visible from Europe at moonrise."),
    ev("e3","eclipse","Partial solar eclipse","2025-03-29T10:47:00Z","About 20% coverage."),
    ev("e4","season","December solstice","2026-12-21T20:50:00Z","Longest night of the year."),
    ev("e5","planet","Jupiter at opposition","2026-01-10T08:00:00Z","Best time to image Jupiter."),
    ev("e6","meteor_shower","Perseids peak","2026-08-12T20:00:00Z","Up to 100 meteors per hour."),
    ev("e7","meteor_shower","Quadrantids peak","2027-01-03T21:00:00Z",""),
    ev("e8","planet","Saturn at opposition","2026-10-04T00:00:00Z",""),
    ev("e9","eclipse","Total solar eclipse","2026-08-12T17:46:00Z","Total in Spain, deep partial in Belgium."),
    ev("e10","season","March equinox","2027-03-20T14:24:00Z",""),
  ];
  const catalog = T.map(t => ({ name: t[0], common_name: t[1], designations: [t[0]], kind: "Galaxy", constellation: "", ra_hours: t[3]/15, dec_degrees: t[4], major_arcmin: t[5]*60, minor_arcmin: t[5]*40, magnitude: 5 }))
    .concat([["NGC 281","Pacman Nebula",13.2,56.6],["IC 434","Horsehead Nebula",85.25,-2.45],["NGC 2244","Rosette Nebula",98,4.95],["NGC 891","Silver Sliver Galaxy",35.6,42.35],["NGC 7380","Wizard Nebula",341.8,58.1]]
    .map(([n,c,ra,dec]) => ({ name: n, common_name: c, designations: [n], kind: "Nebula", constellation: "", ra_hours: ra/15, dec_degrees: dec, major_arcmin: 60, minor_arcmin: 40, magnitude: 7 })));
  const now = Math.floor(Date.now()/3600000)*3600;
  const weather = { timezone: "Europe/Brussels", hours: Array.from({length: 24*7}, (_, i) => { const c = Math.round(50 + 50*Math.sin(i/9)); const cc = Math.max(0, Math.min(100, c - 30));
    return { time: now + i*3600, cloud_cover: cc, cloud_low: cc, cloud_mid: 5, cloud_high: 5, humidity: 80, wind_speed: 8, weather_code: cc > 60 ? 3 : 0, temperature: 3, dew_point: 0, visibility: 20000, precipitation_probability: 5 }; }) };
  // Synthetic nebula thumbnails drawn on a canvas.
  const thumb = (path) => {
    const tg = T.find(t => path.includes(t[0].replace(/ /g,""))) || T[0]; let h = 0; for (const ch of path) h = (h*31 + ch.charCodeAt(0)) >>> 0;
    const r = () => ((h = (h*1664525+1013904223)>>>0)/4294967296);
    const c = document.createElement("canvas"); c.width = 400; c.height = 280; const x = c.getContext("2d");
    x.fillStyle = "#05060c"; x.fillRect(0,0,400,280);
    for (let i = 0; i < 6; i++) { const g = x.createRadialGradient(200+(r()-.5)*90,140+(r()-.5)*60,0,200,140,70+r()*90);
      const [a,b,cc] = tg[2]; g.addColorStop(0,`rgba(${a},${b},${cc},${.35+r()*.3})`); g.addColorStop(1,"rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0,0,400,280); }
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${r()})`; const z = r() < .05 ? 2 : 1; x.fillRect(r()*400, r()*280, z, z); }
    return c.toDataURL("image/jpeg", .85).split(",")[1];
  };
  const H = {
    get_photos: () => photos, get_targets: () => T.map((t,i) => ({ id: "t"+i, name: t[0], description: t[1], goal_hours: 20 })),
    list_sessions: () => sessions, list_gear: () => gear, get_photo_gear: () => photos.map(p => ({ photo_id: p.id, gear_id: "g1" })),
    get_settings: () => ({ latitude: "50.85", longitude: "4.35", elevation: "60" }), get_setting: () => "",
    fetch_celestial_events: () => events, get_custom_events: () => [], get_favorite_event_ids: () => ["e1"], get_photo_event_tags: () => [],
    get_catalog: () => catalog, fetch_weather: () => weather, fetch_session_weather: () => null,
    get_setups: () => [{ id: "seestar-s50", name: "Seestar S50", focal_length_mm: 250, aperture_mm: 50, camera_name: "IMX462", sensor_width_mm: 5.6, sensor_height_mm: 3.2 }, { id: "su1", name: "RedCat + 2600MC", focal_length_mm: 250, aperture_mm: 51, camera_name: "ASI2600MC Pro", sensor_width_mm: 23.5, sensor_height_mm: 15.7 }],
    get_planned_sessions: () => [{ id: "pl1", night: new Date().toISOString().slice(0,10), target_name: "NGC 7380", notes: "" }],
    get_integration_totals: () => T.map((t,i) => ({ target_id: "t"+i, target_name: t[0], filter: i%2 ? "L-eXtreme" : "None", frames: 300+i*40, seconds: (6+i*3)*3600, nights: 4+i })),
    load_thumbnail: (a) => thumb(a.path), load_image: (a) => thumb(a.path), load_export_image: (a) => thumb(a.path),
    get_missing_photos: () => [], find_duplicate_photos: () => [], list_subs: () => [], get_cached_survey_preview: () => null,
    download_survey_preview: () => { throw "offline"; },
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (cb) => { const k = Math.floor(Math.random()*1e9); window["_" + k] = cb; return k; },
    invoke: async (cmd, args) => { if (H[cmd]) return H[cmd](args || {}); if (cmd.startsWith("plugin:")) return null; return null; },
    convertFileSrc: (p) => p,
  };
})();
