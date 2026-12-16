import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { TargetPreview, previewFovArcmin } =
  await server.ssrLoadModule("/src/components/TargetPreview.tsx");
const { PlannerTargetPreview } = await server.ssrLoadModule("/src/components/PlannerTargetPreview.tsx");
const { ReferenceCredit } = await server.ssrLoadModule("/src/components/PlannerReferencePreview.tsx");
const { TargetSheet } = await server.ssrLoadModule("/src/components/TargetSheet.tsx");
const { targetPhotoPreviews, targetPhotoStatus, unambiguousCommonTargetNames } =
  await server.ssrLoadModule("/src/services/planner/targetPhotoPreviews.ts");

const object = {
  name: "M42", common_name: "Orion Nebula", designations: ["M42", "NGC1976"],
  kind: "Nebula", constellation: "Ori", ra_hours: 5.588, dec_degrees: -5.391,
  major_arcmin: 90, minor_arcmin: 60, magnitude: 4,
};
const fov = { widthArcmin: 120, heightArcmin: 60 };

test("survey previews use catalogue coordinates and a bounded field covering the target and setup", () => {
  assert.equal(previewFovArcmin(object), 162);
  assert.equal(previewFovArcmin(object, fov), 168);
  assert.equal(previewFovArcmin({ ...object, major_arcmin: 0 }), 20);
  assert.equal(previewFovArcmin({ ...object, major_arcmin: 1000 }), 600);
});

test("compact survey previews reserve space while they wait to load near the viewport", () => {
  const markup = renderToStaticMarkup(createElement(TargetPreview, { object, fov, compact: true }));
  assert.match(markup, /Loading\.\.\./);
  assert.match(markup, /role="status"/);
  assert.match(markup, /loading-shimmer/);
  assert.ok(!markup.includes("<img"));
  assert.ok(!markup.includes("sheet-caption"));
  assert.ok(!markup.includes("sheet-frame"));
});

test("planner keeps the survey preview mounted offscreen but defers solar lookups", () => {
  const survey = renderToStaticMarkup(createElement(PlannerTargetPreview, {
    object, fov, photos: [], commonNameIsUnique: true,
  }));
  assert.match(survey, /title="Survey preview"/);
  assert.match(survey, /role="status"/);

  const solar = renderToStaticMarkup(createElement(PlannerTargetPreview, {
    object: { ...object, name: "Jupiter", common_name: "" }, fov, photos: [], commonNameIsUnique: false,
  }));
  assert.match(solar, /role="status"/);
  assert.doesNotMatch(solar, /Jupiter illustration/);
});

test("planner shows the sky survey by default and a reference photo only when chosen", () => {
  const unseen = { ...object, name: "NGC7000", common_name: "North America Nebula" };
  const survey = renderToStaticMarkup(createElement(PlannerTargetPreview, {
    object: unseen, fov, photos: [], commonNameIsUnique: true,
  }));
  assert.match(survey, /title="Survey preview"/);
  assert.doesNotMatch(survey, /planner-reference-swap/);

  const reference = renderToStaticMarkup(createElement(PlannerTargetPreview, {
    object: unseen, fov, photos: [], commonNameIsUnique: true, source: "reference",
  }));
  assert.match(reference, /planner-reference-swap/);
});

test("target details retain their full survey preview and field-of-view explanation", () => {
  const markup = renderToStaticMarkup(createElement(TargetSheet, {
    title: "Orion Nebula", object, fov, onClose() {},
  }));
  assert.match(markup, /Loading preview\.\.\./);
  assert.match(markup, /Survey preview, 2\.80/);
  assert.match(markup, /dashed frame is your setup/);
});

test("reference credits identify the creator, license, source, and crop", () => {
  const photo = {
    url: "https://upload.wikimedia.org/example.jpg",
    fileUrl: "https://commons.wikimedia.org/wiki/File:Example.jpg",
    author: "Alex Example",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0",
  };
  const markup = renderToStaticMarkup(createElement(ReferenceCredit, { photo }));
  assert.match(markup, /href="https:\/\/commons\.wikimedia\.org\/wiki\/File:Example\.jpg"/);
  assert.match(markup, /Alex Example \/ Commons/);
  assert.match(markup, /href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0"/);
  assert.match(markup, /CC BY 4\.0/);
  assert.match(markup, /cropped/);

  const publicDomain = renderToStaticMarkup(createElement(ReferenceCredit, {
    photo: { ...photo, author: "", license: "Public domain", licenseUrl: null },
  }));
  assert.match(publicDomain, /Wikimedia Commons/);
  assert.match(publicDomain, /Public domain/);
  assert.equal((publicDomain.match(/<a /g) ?? []).length, 1);
});

test("local target previews match unambiguous aliases and prefer processed, recent photos", () => {
  const catalog = [
    object,
    { ...object, name: "NGC 1", common_name: "", designations: ["IC1"] },
    { ...object, name: "NGC 2", common_name: "", designations: ["IC1"] },
  ];
  const photos = [
    { id: "raw", target_name: "M42", stage: "raw", capture_date: "2026-03-01", group_id: "same", exposure_seconds: 60, exposure_count: 10 },
    { id: "processed-old", target_name: "NGC 1976", stage: "processed", capture_date: "2026-01-01", group_id: "same", exposure_seconds: 60, exposure_count: 8 },
    { id: "processed-new", target_name: "Orion Nebula", stage: "processed", capture_date: "2026-02-01", exposure_seconds: 60, exposure_count: 5 },
    { id: "ambiguous", target_name: "IC1", stage: "processed" },
    { id: "custom", target_name: "M42 mosaic" },
  ];
  const result = targetPhotoPreviews(catalog, photos);
  assert.deepEqual(result.get("M42").map((photo) => photo.id), ["processed-new", "processed-old", "raw"]);
  assert.equal(result.has("NGC 1"), false);
  assert.equal(result.has("NGC 2"), false);
  assert.deepEqual(photos.map((photo) => photo.id), ["raw", "processed-old", "processed-new", "ambiguous", "custom"]);
  assert.deepEqual(targetPhotoStatus(result.get("M42")), { fresh: false, hours: 0.25 });
  assert.deepEqual(targetPhotoStatus([{ id: "no-exposure" }]), { fresh: false, hours: 0 });
  assert.deepEqual(targetPhotoStatus(undefined), { fresh: true, hours: 0 });
});

test("reference searches only use common names that identify one catalog object", () => {
  const catalog = [
    object,
    { ...object, name: "NGC 1", common_name: "Shared Nebula", designations: [] },
    { ...object, name: "NGC 2", common_name: "Shared Nebula", designations: [] },
    { ...object, name: "NGC 3", common_name: "NGC 1", designations: [] },
  ];
  assert.deepEqual([...unambiguousCommonTargetNames(catalog)], ["M42"]);
});

test("solar previews use clearly labelled illustrations with unique SVG definitions", () => {
  const solar = (name) => createElement(TargetPreview, {
    key: name, object: { ...object, name, common_name: "", kind: "Planet" }, compact: true,
  });
  const markup = renderToStaticMarkup(createElement("div", null, solar("Jupiter"), solar("Saturn")));
  assert.match(markup, /aria-label="Jupiter illustration"/);
  assert.match(markup, /aria-label="Saturn illustration"/);
  assert.ok(!markup.includes("hips2fits"));
  assert.ok(!markup.includes("sheet-caption"));
  const ids = [...markup.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, 6);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of markup.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(match[1]));
  const full = renderToStaticMarkup(createElement(TargetPreview, {
    object: { ...object, name: "Jupiter", common_name: "" },
  }));
  assert.match(full, /Illustration, not a photograph/);
});

test("only wide star-cluster fields use the Mellinger mosaic", async () => {
  const { wideFieldSurvey } = await server.ssrLoadModule("/src/components/TargetPreview.tsx");
  const cluster = { ...object, kind: "Open cluster" };
  assert.equal(wideFieldSurvey(cluster, 206), true);
  assert.equal(wideFieldSurvey(cluster, 90), false);
  assert.equal(wideFieldSurvey({ ...object, kind: "Cluster and nebula" }, 206), false);
  assert.equal(wideFieldSurvey(object, 206), false);
});
