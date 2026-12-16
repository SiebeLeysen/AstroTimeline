import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Observer } from "astronomy-engine";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { observerLocation, skyAppearance, weatherCondition } = await server.ssrLoadModule("/src/services/skyAppearance.ts");
const { moonStatus } = await server.ssrLoadModule("/src/components/timeline/moon.ts");
const { MoonPhase, WeatherGlyph } = await server.ssrLoadModule("/src/components/CurrentSky.tsx");
const { AppearanceProvider, ThemeControls } = await server.ssrLoadModule("/src/components/AppearanceProvider.tsx");
const { WeeklyOutlook } = await server.ssrLoadModule("/src/components/WeeklyOutlook.tsx");
const { HorizontalTimeline } = await server.ssrLoadModule("/src/components/timeline/HorizontalTimeline.tsx");
const { DaylightSky } = await server.ssrLoadModule("/src/components/DaylightSky.tsx");
const { default: Starfield } = await server.ssrLoadModule("/src/components/Starfield.tsx");
const brussels = { lat: 50.85, lon: 4.35, elevation: 10 };
const noon = new Date("2026-06-21T11:00:00Z");
const midnight = new Date("2026-06-21T23:00:00Z");

function forecast(values, date = noon) {
  return { timezone: "Europe/Brussels", hours: [{ time: date.getTime() / 1000, ...values }] };
}

test("observer coordinates reject blank, partial, infinite, and out-of-range values", () => {
  for (const [lat, lon] of [["", ""], [" ", "4"], ["50bad", "4"], ["Infinity", "4"], ["91", "4"], ["50", "-181"]]) {
    assert.equal(observerLocation(lat, lon, "0"), null);
  }
  assert.deepEqual(observerLocation("0", "0", "bad"), { lat: 0, lon: 0, elevation: 0 });
  assert.deepEqual(observerLocation("-50.5", "4.25", "10"), { lat: -50.5, lon: 4.25, elevation: 10 });
});

test("Auto follows the observer's Sun, not the device's clock or season", () => {
  assert.equal(skyAppearance(noon, brussels, null).theme, "light");
  assert.equal(skyAppearance(midnight, brussels, null).theme, "dark");
  const opposite = { lat: -50.85, lon: -175.65, elevation: 0 };
  assert.equal(skyAppearance(noon, opposite, null).theme, "dark");
  assert.equal(skyAppearance(new Date("2026-06-21T12:00:00Z"), { lat: 89, lon: 0, elevation: 0 }, null).theme, "light");
  assert.equal(skyAppearance(new Date("2026-12-21T12:00:00Z"), { lat: 89, lon: 0, elevation: 0 }, null).theme, "dark");
});

test("twilight has a warm accent around sunrise and sunset", () => {
  const dawn = skyAppearance(new Date("2026-06-21T03:30:00Z"), brussels, null);
  const dusk = skyAppearance(new Date("2026-06-21T20:00:00Z"), brussels, null);
  assert.equal(dawn.period, "Dawn");
  assert.equal(dawn.palette, "twilight");
  assert.equal(dusk.period, "Dusk");
  assert.equal(dusk.palette, "twilight");
});

test("nearest fresh weather changes accents without overriding daylight", () => {
  assert.equal(skyAppearance(noon, brussels, forecast({ cloud_cover: 10 })).palette, "day");
  const clouds = skyAppearance(noon, brussels, forecast({ cloud_cover: 65, temperature: 12.6 }));
  assert.equal(clouds.palette, "cloud");
  assert.equal(clouds.theme, "light");
  assert.equal(clouds.temperature, 13);
  assert.equal(clouds.cloudCover, 65);
  assert.equal(clouds.windSpeed, null);
  assert.equal(skyAppearance(noon, brussels, forecast({ cloud_cover: 30 })).condition, "Partly cloudy");
  assert.equal(skyAppearance(noon, brussels, forecast({ cloud_cover: 64, precipitation_probability: 49 })).condition, "Partly cloudy");
  const rain = skyAppearance(midnight, brussels, forecast({ cloud_cover: 90, precipitation_probability: 50 }, midnight));
  assert.equal(rain.palette, "rain");
  assert.equal(rain.condition, "Precipitation likely");
  assert.equal(rain.weatherKind, "precipitation");
  assert.equal(rain.precipitationProbability, 50);
  assert.equal(rain.theme, "dark");
});

test("weather codes describe sunshine, cloud, fog, rain, snow, and storms", () => {
  const cases = [
    [0, true, "sun", "Clear skies", "day"],
    [0, false, "clear", "Clear night", "night"],
    [2, true, "partly-cloudy", "Partly cloudy", "day"],
    [3, true, "cloud", "Overcast", "cloud"],
    [45, true, "fog", "Fog", "cloud"],
    [51, true, "drizzle", "Light drizzle", "rain"],
    [63, true, "rain", "Rain", "rain"],
    [66, true, "sleet", "Freezing rain", "snow"],
    [73, true, "snow", "Snow", "snow"],
    [82, true, "rain", "Heavy rain showers", "rain"],
    [86, true, "snow", "Heavy snow showers", "snow"],
    [95, true, "storm", "Thunderstorm", "storm"],
  ];
  for (const [code, daylight, kind, label, palette] of cases) {
    const result = skyAppearance(daylight ? noon : midnight, brussels, forecast({
      weather_code: code, cloud_cover: 80, precipitation_probability: 60,
    }, daylight ? noon : midnight));
    assert.equal(result.weatherKind, kind, `WMO ${code}`);
    assert.equal(result.condition, label, `WMO ${code}`);
    assert.equal(result.palette, palette, `WMO ${code}`);
    const markup = renderToStaticMarkup(createElement(WeatherGlyph, { kind }));
    assert.match(markup, new RegExp(`weather-glyph-${kind}`));
    assert.ok(!markup.includes("NaN"));
  }
  assert.deepEqual(weatherCondition(101, 30, 0, true), { kind: "partly-cloudy", label: "Partly cloudy" });
});

test("empty, missing, invalid, and stale weather never masquerades as clear skies", () => {
  for (const weather of [null, { hours: [] }, forecast({ cloud_cover: null }), forecast({ cloud_cover: NaN }), forecast({ cloud_cover: 90 }, midnight)]) {
    const result = skyAppearance(noon, brussels, weather);
    assert.equal(result.condition, null);
    assert.equal(result.palette, "day");
  }
});

test("missing location has an explicit local-clock fallback at day boundaries", () => {
  for (const [hour, expected] of [[6, "dark"], [7, "light"], [18, "light"], [19, "dark"]]) {
    const result = skyAppearance(new Date(2026, 5, 21, hour), null, null);
    assert.equal(result.theme, expected);
    assert.equal(result.approximate, true);
  }
});

test("moon phase uses astronomical illumination and distinguishes waxing from waning", () => {
  const full = moonStatus(new Date("2026-11-24T14:53:00Z"));
  const fresh = moonStatus(new Date("2026-11-09T07:02:00Z"));
  assert.equal(full.name, "Full Moon");
  assert.equal(full.illumination, 100);
  assert.equal(fresh.name, "New Moon");
  assert.equal(fresh.illumination, 0);
  const waxing = moonStatus(new Date("2026-11-17T12:00:00Z"));
  const waning = moonStatus(new Date("2026-11-30T12:00:00Z"));
  assert.ok(waxing.angle < 180);
  assert.ok(waning.angle > 180);
  for (const moon of [full, fresh, waxing, waning]) {
    const markup = renderToStaticMarkup(createElement(MoonPhase, moon));
    assert.ok(markup.includes(`${moon.illumination}% illuminated`));
    assert.equal(markup.includes("scale(-1 1)"), moon.angle > 180);
    assert.ok(!markup.includes("NaN"));
  }
});

test("theme choices expose the current selection", () => {
  const markup = renderToStaticMarkup(createElement(AppearanceProvider, null, createElement(ThemeControls)));
  assert.match(markup, /role="group" aria-label="Color theme"/);
  assert.match(markup, /aria-pressed="false">Light/);
  assert.match(markup, /aria-pressed="false">Dark/);
  assert.match(markup, /aria-pressed="true">Auto/);
});

test("light celestial artwork is decorative in the background and timeline", () => {
  const art = renderToStaticMarkup(createElement(DaylightSky));
  assert.match(art, /aria-hidden="true"/);
  assert.match(art, /focusable="false"/);
  for (const shape of ["daylight-orbits", "daylight-constellations", "daylight-comet"]) {
    assert.ok(art.includes(shape));
  }
  const background = renderToStaticMarkup(createElement(Starfield));
  assert.match(background, /class="starfield" aria-hidden="true"/);
  assert.ok(background.includes("daylight-sky"));
});

test("timeline keeps overview controls and its legend outside the scrolling canvas", () => {
  const markup = renderToStaticMarkup(createElement(AppearanceProvider, null,
    createElement(HorizontalTimeline, {
      items: [{ id: "photo", type: "photo", title: "Orion Nebula", timestamp: noon }],
      selectedItem: null, onSelect() {}, onToggleFavorite() {}, onDeleteEvent() {}, onOpenImage() {},
    }),
  ));
  for (const label of ["Years", "Months", "Nights", "First", "Today", "Latest photo"]) {
    assert.ok(markup.includes(`>${label}</button>`));
  }
  assert.match(markup, /class="timeline-range"/);
  assert.ok(markup.includes('class="daylight-sky"'));
  assert.match(markup, /class="overview-strip"/);
  assert.ok(markup.indexOf('class="overview-strip"') < markup.indexOf('class="timeline-scroll"'));
  const footer = markup.indexOf('class="timeline-footer"');
  assert.ok(footer > markup.indexOf('class="timeline-canvas"'));
  assert.ok(markup.indexOf('class="timeline-legend"') > footer);
});

test("weekly outlook exposes exactly one selected forecast day", () => {
  const start = Math.floor(Date.now() / 3600000) * 3600;
  const weather = {
    timezone: "Europe/Brussels",
    hours: Array.from({ length: 240 }, (_, i) => ({
      time: start + (i - 24) * 3600,
      cloud_cover: 20, cloud_low: 10, cloud_mid: 10, cloud_high: 10,
      humidity: 60, wind_speed: 4, temperature: 10, dew_point: 5,
      visibility: 12000, precipitation_probability: 0, weather_code: 1,
    })),
  };
  const markup = renderToStaticMarkup(createElement(WeeklyOutlook, {
    observer: new Observer(50.85, 4.35, 10),
    weather, catalog: [], fov: null, planned: [], selected: 2,
    onPlan() {}, onSelect() {},
  }));
  assert.equal((markup.match(/class="week-day/g) ?? []).length, 7);
  assert.equal((markup.match(/aria-pressed="true"/g) ?? []).length, 1);
  assert.match(markup, /class="week-day week-day-active" aria-pressed="true"/);
});
