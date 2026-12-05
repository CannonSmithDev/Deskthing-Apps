import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeRemarks, describeWx, formatAge, formatPeriodTime, formatTime, formatWind } from "./format.ts";

test("KPRC remarks decode", () => {
  const r = decodeRemarks("METAR KPRC 050153Z 26004KT 10SM SCT020 04/01 A2998 RMK AO2 SLP125 T00440011 $");
  assert.deepEqual(
    r.map((x) => x.text),
    [
      "Automated station with precip sensor",
      "Sea-level pressure 1012.5 hPa",
      "Temp 4.4°C, dew point 1.1°C",
      "Station needs maintenance",
    ],
  );
});

test("more US remarks", () => {
  const r = decodeRemarks(
    "METAR KXYZ 051755Z 31015G25KT 3SM -RA BR OVC008 M01/M02 A2992 RMK AO2 PK WND 32030/1730 WSHFT 1715 RAB25 SLP987 P0012 60034 T10061017 11011 21022 58015 TSNO",
  );
  const byCode = Object.fromEntries(r.map((x) => [x.code, x.text]));
  assert.equal(byCode["PK WND 32030/1730"], "Peak wind 320° 30 kt at 17:30");
  assert.equal(byCode["WSHFT 1715"], "Wind shift at 17:15");
  assert.equal(byCode["RAB25"], "rain began :25");
  assert.equal(byCode["SLP987"], "Sea-level pressure 998.7 hPa");
  assert.equal(byCode["P0012"], "Precip last hour 0.12 in");
  assert.equal(byCode["60034"], "3/6-hour precip 0.34 in");
  assert.equal(byCode["T10061017"], "Temp -0.6°C, dew point -1.7°C");
  assert.equal(byCode["11011"], "6-hour max temp -1.1°C");
  assert.equal(byCode["21022"], "6-hour min temp -2.2°C");
  // Tendency code 8 (WMO 0200): steady or increasing, then decreasing
  assert.equal(byCode["58015"], "3-hour pressure falling after rising/steady, 1.5 hPa");
  assert.equal(byCode["TSNO"], "Lightning sensor not available");
  assert.deepEqual(decodeRemarks("METAR KXYZ 051755Z 00000KT 10SM CLR 10/00 A3000"), []);
  assert.equal(decodeRemarks("X RMK FOO")[0].text, null); // unknown passes through
});

test("wind / wx / time formatting", () => {
  assert.equal(formatWind(260, 4, null), "260° 4 kt");
  assert.equal(formatWind(90, 15, 25), "090° 15G25 kt");
  assert.equal(formatWind("VRB", 3, null), "VRB 3 kt");
  assert.equal(formatWind(0, 0, null), "Calm");
  assert.equal(describeWx("-RA BR"), "light rain, mist");
  assert.equal(describeWx("+TSRA"), "heavy thunderstorm rain");
  assert.equal(describeWx("VCSH"), "nearby showers");

  const obs = Date.UTC(2026, 11, 5, 1, 53); // 0153Z
  const now = obs + 12 * 60_000;
  assert.equal(formatAge(obs, now), "12 min ago");
  assert.equal(formatAge(obs, obs + 95 * 60_000), "1 h 35 min ago");
  assert.equal(formatTime(obs, { now, tzOffsetMin: 0, mode: "zulu" }), "0153Z");
  // Arizona is UTC-7 all year: 0153Z = 6:53 PM previous day
  assert.equal(formatTime(obs, { now, tzOffsetMin: -420, mode: "local" }), "6:53 PM");
  assert.equal(formatPeriodTime(Date.UTC(2026, 11, 5, 3), { now, tzOffsetMin: 0, mode: "zulu" }), "05/03Z");
  assert.equal(formatPeriodTime(Date.UTC(2026, 11, 5, 3), { now, tzOffsetMin: -420, mode: "local" }), "8 PM");
  assert.equal(formatPeriodTime(Date.UTC(2026, 11, 5, 18), { now, tzOffsetMin: -420, mode: "local" }), "Sat 11 AM");
});
