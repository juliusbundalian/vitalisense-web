import { expect, test } from "vitest";
import { parseEvent } from "@vitali-sense/contracts";

const start = {
  schemaVersion: 1,
  deviceId: "device-001",
  bindingId: "binding-01",
  sessionId: "session-01",
  startedAt: "2026-12-27T10:00:00.000Z",
  clockQuality: "synced",
  firmwareVersion: "sim-1",
  protocolVersion: "v1",
};
const base = {
  quality: "good",
  sampleCount: 30,
  methodVersion: "sim-1",
  unavailableReason: null,
};
const metrics = {
  heartRate: { ...base, unit: "bpm", value: 74 },
  spo2: {
    ...base,
    unit: "%",
    value: null,
    quality: "unavailable",
    unavailableReason: "motion",
  },
  skinTemperature: { ...base, unit: "°C", value: 33.2 },
  gsr: { ...base, unit: "counts", value: 812, gain: 1, calibrationId: "sim-1" },
};
const result = {
  ...start,
  outcome: "complete",
  durationMs: 30000,
  endedAt: "2026-12-27T10:00:30.000Z",
  metrics,
  flags: [],
};
const aborted = {
  ...start,
  outcome: "aborted",
  durationMs: 9000,
  endedAt: "2026-12-27T10:00:09.000Z",
  failureCode: "reset",
  flags: [],
};
const encode = (event: unknown) => Buffer.from(JSON.stringify(event));
test.each([start, result, aborted])(
  "round trips event %# without substituting missing readings",
  (event) => {
    expect(parseEvent(encode(event))).toStrictEqual(event);
  },
);
test.each([
  { ...start, patientId: "forbidden" },
  { ...start, schemaVersion: 2 },
  { ...start, deviceId: "../bad" },
  { ...start, startedAt: "2026-02-30T00:00:00.000Z" },
  { ...result, durationMs: 29000 },
  { ...result, endedAt: "2026-12-27T10:00:29.000Z" },
  { ...aborted, metrics },
  { ...result, metrics: { ...metrics, stress: 2 } },
  {
    ...result,
    metrics: { ...metrics, heartRate: { ...metrics.heartRate, unit: "%" } },
  },
  {
    ...result,
    metrics: {
      ...metrics,
      heartRate: { ...metrics.heartRate, sampleCount: -1 },
    },
  },
  {
    ...result,
    metrics: { ...metrics, spo2: { ...metrics.spo2, unavailableReason: null } },
  },
  {
    ...result,
    metrics: { ...metrics, spo2: { ...base, unit: "%", value: 101 } },
  },
  {
    ...result,
    metrics: { ...metrics, gsr: { ...metrics.gsr, gain: undefined } },
  },
  {
    ...result,
    metrics: { ...metrics, gsr: { ...metrics.gsr, validated: true } },
  },
])("rejects invalid wire fields %#", (event) => {
  expect(() => parseEvent(encode(event))).toThrow();
});
test.each([
  JSON.stringify(result).replace('"value":74', '"value":1e400'),
  JSON.stringify(result).replace('"value":74', '"value":73,"va\\u006cue":74'),
  JSON.stringify(start).replace("{", '{"schemaVersion":2,'),
  JSON.stringify(start) + "//comment",
  JSON.stringify(start) + " ".repeat(16384),
])("rejects invalid JSON, duplicate keys or oversized body %#", (body) => {
  expect(() => parseEvent(Buffer.from(body))).toThrow();
});

test("keeps the gain and calibration metadata in the typed GSR result", () => {
  const parsed = parseEvent(encode(result));
  if (!("outcome" in parsed) || parsed.outcome !== "complete")
    throw new Error("Expected complete result");
  expect(parsed.metrics.gsr.gain).toBe(1);
  expect(parsed.metrics.gsr.calibrationId).toBe("sim-1");
});
test("requires millisecond precision with a UTC Z suffix", () => {
  expect(() =>
    parseEvent(
      encode({ ...start, startedAt: "2026-12-27T10:00:00.000+00:00" }),
    ),
  ).toThrow();
});
test("rejects a zero-sample good reading", () => {
  expect(() =>
    parseEvent(
      encode({
        ...result,
        metrics: {
          ...metrics,
          heartRate: { ...metrics.heartRate, sampleCount: 0 },
        },
      }),
    ),
  ).toThrow();
});

test("preserves four unavailable readings without substituting zero or stress", () => {
  const missing = {
    quality: "unavailable",
    sampleCount: 0,
    value: null,
    unavailableReason: "no-contact",
  };
  const unavailable = {
    ...result,
    metrics: {
      heartRate: { ...metrics.heartRate, ...missing },
      spo2: { ...metrics.spo2, ...missing },
      skinTemperature: { ...metrics.skinTemperature, ...missing },
      gsr: { ...metrics.gsr, ...missing },
    },
  };
  expect(parseEvent(encode(unavailable))).toStrictEqual(unavailable);
});
