import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReports,
  ceilingFeet,
  densityAltitude,
  deriveConditions,
  pressureAltitude,
  rankRunways,
  relativeHumidity,
  runwayEnds,
  windComponents,
  type ApiAirport,
  flightCategory,
  hPaToInHg,
  normalizeClouds,
  parseStationList,
  parseVisibilityMiles,
  toMetarView,
  toTafView,
  windDirection,
  type ApiMetar,
  type ApiTaf,
} from "./aviation.ts";

// Real KPRC responses from aviationweather.gov (2026-12-05 02:00Z)
const KPRC_METAR: ApiMetar = {
  icaoId: "KPRC",
  obsTime: 1796435580,
  reportTime: "2026-12-05T02:00:00.000Z",
  temp: 4.4,
  dewp: 1.1,
  wdir: 260,
  wspd: 4,
  visib: "10+",
  altim: 1015.3,
  rawOb: "METAR KPRC 050153Z 26004KT 10SM SCT020 04/01 A2998 RMK AO2 SLP125 T00440011 $",
  name: "Prescott/Love Fld, AZ, US",
  clouds: [{ cover: "SCT", base: 2000 }],
  fltCat: "VFR",
};

const KPRC_TAF: ApiTaf = {
  icaoId: "KPRC",
  issueTime: "2026-12-04T23:20:00.000Z",
  validTimeFrom: 1796428800,
  validTimeTo: 1796515200,
  rawTAF:
    "TAF KPRC 042320Z 0500/0524 24010KT P6SM VCSH BKN050 FM050300 20005KT P6SM FEW050 FM051200 VRB06KT P6SM SCT250 FM051800 31010KT P6SM FEW250",
  name: "Prescott/Love Fld",
  fcsts: [
    { timeFrom: 1796428800, timeTo: 1796439600, fcstChange: null, wdir: 240, wspd: 10, wgst: null, visib: "6+", wxString: "VCSH", clouds: [{ cover: "BKN", base: 5000, type: null }] },
    { timeFrom: 1796439600, timeTo: 1796472000, fcstChange: "FM", wdir: 200, wspd: 5, visib: "6+", clouds: [{ cover: "FEW", base: 5000 }] },
    { timeFrom: 1796472000, timeTo: 1796493600, fcstChange: "FM", wdir: "VRB", wspd: 6, visib: "6+", clouds: [{ cover: "SCT", base: 25000 }] },
    { timeFrom: 1796493600, timeTo: 1796515200, fcstChange: "FM", wdir: 310, wspd: 10, visib: "6+", clouds: [{ cover: "FEW", base: 25000 }] },
  ],
};

// Real KPRC airport record (runways + elevation)
const KPRC_AIRPORT: ApiAirport = {
  icaoId: "KPRC",
  name: "PRESCOTT/PRESCOTT RGNL/ERNEST A LOVE FLD ",
  elev: 1538,
  magdec: "13E",
  runways: [
    { id: "03L/21R", dimension: "4846x60", alignment: 41 },
    { id: "03R/21L", dimension: "7619x150", alignment: 41 },
    { id: "12/30", dimension: "4408x75", alignment: 137 },
  ],
};

const near = (actual: number | null, expected: number, tol: number, what: string) =>
  assert.ok(actual !== null && Math.abs(actual - expected) <= tol, `${what}: got ${actual}, expected ~${expected}`);

test("visibility parsing", () => {
  assert.equal(parseVisibilityMiles("10+"), 10);
  assert.equal(parseVisibilityMiles("6+"), 6);
  assert.equal(parseVisibilityMiles("P6SM"), 6);
  assert.equal(parseVisibilityMiles("1/2"), 0.5);
  assert.equal(parseVisibilityMiles("1 1/2"), 1.5);
  assert.equal(parseVisibilityMiles("M1/4"), 0.25);
  assert.equal(parseVisibilityMiles(3), 3);
  assert.equal(parseVisibilityMiles(null), null);
  assert.equal(parseVisibilityMiles(""), null);
  assert.equal(parseVisibilityMiles("junk"), null);
});

test("ceiling uses lowest BKN/OVC/OVX or vertical visibility, ignores FEW/SCT", () => {
  assert.equal(ceilingFeet(normalizeClouds([{ cover: "SCT", base: 2000 }])), null);
  assert.equal(
    ceilingFeet(normalizeClouds([{ cover: "FEW", base: 800 }, { cover: "OVC", base: 4000 }, { cover: "BKN", base: 2500 }])),
    2500,
  );
  assert.equal(ceilingFeet([], 300), 300);
  assert.equal(ceilingFeet(normalizeClouds([{ cover: "CLR" }])), null);
});

test("flight category boundaries", () => {
  assert.equal(flightCategory(10, null), "VFR");
  assert.equal(flightCategory(10, 3100), "VFR");
  assert.equal(flightCategory(10, 3000), "MVFR");
  assert.equal(flightCategory(5, null), "MVFR");
  assert.equal(flightCategory(10, 1000), "MVFR");
  assert.equal(flightCategory(10, 999), "IFR");
  assert.equal(flightCategory(2.5, null), "IFR");
  assert.equal(flightCategory(1, 600), "IFR");
  assert.equal(flightCategory(0.75, 2000), "LIFR");
  assert.equal(flightCategory(10, 400), "LIFR");
  assert.equal(flightCategory(null, null), "UNK");
});

test("wind direction and altimeter", () => {
  assert.equal(windDirection("VRB"), "VRB");
  assert.equal(windDirection(260), 260);
  assert.equal(windDirection("090"), 90);
  assert.equal(windDirection(null), null);
  assert.equal(hPaToInHg(1015.3), 29.98); // matches A2998 in the raw METAR
  assert.equal(hPaToInHg(null), null);
});

test("KPRC METAR decodes", () => {
  const m = toMetarView(KPRC_METAR);
  assert.equal(m.fltCat, "VFR");
  assert.equal(m.windDir, 260);
  assert.equal(m.windSpdKt, 4);
  assert.equal(m.windGustKt, null);
  assert.equal(m.visib, "10+");
  assert.equal(m.ceilingFt, null);
  assert.equal(m.tempC, 4.4);
  assert.equal(m.dewpC, 1.1);
  assert.equal(m.altimInHg, 29.98);
  assert.equal(m.obsTime, 1796435580 * 1000);
  assert.match(m.raw, /^METAR KPRC 050153Z/);
});

test("clear sky from summary cover field (real 0253Z KPRC shape)", () => {
  const m = toMetarView({ ...KPRC_METAR, clouds: [], cover: "CLR", rawOb: "METAR KPRC 050253Z 22006KT 10SM CLR 04/01 A2998" });
  assert.deepEqual(m.clouds, [{ cover: "CLR", base: null, type: null }]);
  assert.equal(m.ceilingFt, null);
  // Layers present -> summary cover ignored
  assert.equal(toMetarView({ ...KPRC_METAR, cover: "SCT" }).clouds.length, 1);
});

test("METAR falls back to computed category when API omits it", () => {
  const m = toMetarView({ icaoId: "KXXX", visib: "1/2", clouds: [{ cover: "OVC", base: 200 }] });
  assert.equal(m.fltCat, "LIFR");
  assert.equal(m.ceilingFt, 200);
});

test("KPRC TAF decodes into periods", () => {
  const t = toTafView(KPRC_TAF);
  assert.equal(t.periods.length, 4);
  assert.equal(t.validFrom, 1796428800 * 1000);
  assert.equal(t.validTo, 1796515200 * 1000);
  const [p0, p1, p2] = t.periods;
  assert.equal(p0.change, null);
  assert.equal(p0.ceilingFt, 5000);
  assert.equal(p0.fltCat, "VFR");
  assert.equal(p0.wx, "VCSH");
  assert.equal(p1.change, "FM");
  assert.equal(p2.windDir, "VRB");
});

test("station list parsing", () => {
  assert.deepEqual(parseStationList("kprc, KSEZ ;kflg KPRC"), ["KPRC", "KSEZ", "KFLG"]);
  assert.deepEqual(parseStationList(""), []);
  assert.deepEqual(parseStationList("KPRC, toolongcode, !!"), ["KPRC"]);
});

test("pressure / density altitude and humidity (KPRC, elev 1528 m, 29.98, 4.4/1.1 C)", () => {
  const elevFt = Math.round(1528 * 3.28084); // 5013
  const pa = pressureAltitude(elevFt, 29.98);
  assert.equal(pa, 4953); // 5013 + (29.92 - 29.98) * 1000
  // ISA at 4953 ft = 15 - 9.9 = 5.1 C; OAT 4.4 -> slightly below PA
  near(densityAltitude(pa, 4.4), 4870, 3, "density altitude");
  near(relativeHumidity(4.4, 1.1), 79, 1, "RH");
  assert.equal(relativeHumidity(10, 10), 100);
  assert.equal(pressureAltitude(null, 29.92), null);
  const d = deriveConditions(toMetarView({ ...KPRC_METAR, elev: 1528 }), 1528)!;
  assert.equal(d.elevFt, 5013);
  assert.equal(d.spreadC, 3.3);
  assert.equal(d.qnhHpa, 1015);
});

test("wind components", () => {
  // Straight down the runway
  assert.deepEqual(windComponents(360, 360, 10), { headwind: 10, crosswind: 0 });
  // Direct crosswind from the right
  assert.deepEqual(windComponents(360, 90, 10), { headwind: 0, crosswind: 10 });
  // From the left
  assert.deepEqual(windComponents(360, 270, 10), { headwind: 0, crosswind: -10 });
  // Tailwind
  assert.deepEqual(windComponents(360, 180, 10), { headwind: -10, crosswind: 0 });
});

test("KPRC runway ends and ranking for wind 260 at 4", () => {
  const ends = runwayEnds(KPRC_AIRPORT.runways);
  assert.deepEqual(
    ends.map((e) => `${e.id}:${e.headingTrue}`),
    ["03L:41", "21R:221", "03R:41", "21L:221", "12:137", "30:317"],
  );
  const ranked = rankRunways(ends, 260, 4);
  // 21L and 21R share the best headwind; longer 21L wins the tie.
  assert.equal(ranked[0].id, "21L");
  assert.equal(ranked[1].id, "21R");
  near(ranked[0].headwindKt, 3.1, 0.1, "21L headwind");
  near(ranked[0].crosswindKt, 2.5, 0.1, "21L crosswind (from right)");
  assert.equal(ranked[0].lengthFt, 7619);
  // Calm / variable -> no components, original order
  assert.equal(rankRunways(ends, "VRB", 5)[0].headwindKt, null);
  assert.equal(rankRunways(ends, 260, 0)[0].id, "03L");
  // Helipads are skipped
  assert.equal(runwayEnds([{ id: "H1", alignment: 0 }]).length, 0);
});

test("buildReports keeps requested order and handles missing data", () => {
  const older: ApiMetar = { ...KPRC_METAR, obsTime: 1796431980, rawOb: "older" };
  const reports = buildReports(["KSEZ", "KPRC"], [older, KPRC_METAR], [KPRC_TAF], [KPRC_AIRPORT]);
  assert.equal(reports.length, 2);
  assert.equal(reports[0].icao, "KSEZ");
  assert.equal(reports[0].metar, null);
  assert.equal(reports[0].taf, null);
  assert.deepEqual(reports[0].runways, []);
  assert.equal(reports[0].derived, null);
  assert.equal(reports[1].runways[0].id, "21L");
  assert.equal(reports[1].derived!.elevFt, Math.round(1538 * 3.28084)); // airport elev used when METAR lacks it
  assert.equal(reports[1].icao, "KPRC");
  assert.match(reports[1].metar!.raw, /^METAR KPRC/); // newest of the two wins
  assert.equal(reports[1].taf!.periods.length, 4);
  assert.equal(reports[1].name, "Prescott/Love Fld, AZ, US");
});
