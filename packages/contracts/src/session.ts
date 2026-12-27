import { visit } from "jsonc-parser";
import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const timestamp = z.iso.datetime({ precision: 3 });
const version = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/);
const start = z.strictObject({
  schemaVersion: z.literal(1),
  deviceId: id,
  bindingId: id,
  sessionId: id,
  startedAt: timestamp,
  clockQuality: z.enum(["synced", "uncertain"]),
  firmwareVersion: version,
  protocolVersion: z.literal("v1"),
});

function reading<U extends string, E extends z.ZodRawShape>(
  unit: U,
  value: z.ZodNumber,
  extra: E,
) {
  const fields = { unit: z.literal(unit), methodVersion: version, ...extra };
  return z.discriminatedUnion("quality", [
    z.strictObject({
      ...fields,
      quality: z.literal("good"),
      sampleCount: z.int().positive(),
      value,
      unavailableReason: z.null(),
    }),
    z.strictObject({
      ...fields,
      quality: z.literal("unavailable"),
      sampleCount: z.int().nonnegative(),
      value: z.null(),
      unavailableReason: id,
    }),
  ]);
}
const metrics = z.strictObject({
  heartRate: reading("bpm", z.number(), {}),
  spo2: reading("%", z.number().min(0).max(100), {}),
  skinTemperature: reading("°C", z.number(), {}),
  gsr: reading("counts", z.number().int(), {
    gain: z.number().positive(),
    calibrationId: id,
  }),
});
const end = start.extend({ endedAt: timestamp, flags: z.array(id).max(32) });
const result = z
  .discriminatedUnion("outcome", [
    end.extend({
      outcome: z.literal("complete"),
      durationMs: z.literal(30000),
      metrics,
    }),
    end.extend({
      outcome: z.literal("aborted"),
      durationMs: z.int().min(0).max(30000),
      failureCode: id,
    }),
  ])
  .refine(
    (e) => Date.parse(e.endedAt) - Date.parse(e.startedAt) === e.durationMs,
    "Inconsistent capture interval",
  );

export type StartEvent = z.infer<typeof start>;
export type ResultEvent = z.infer<typeof result>;

// JSON.parse silently overwrites duplicate keys. Inspect decoded keys before parsing.
function checkKeys(text: string) {
  const levels: Set<string>[] = [];
  visit(
    text,
    {
      onObjectBegin() {
        levels.push(new Set());
      },
      onObjectProperty(key) {
        const seen = levels.at(-1)!;
        if (seen.has(key)) throw new Error("Duplicate JSON key");
        seen.add(key);
      },
      onObjectEnd() {
        levels.pop();
      },
      onError() {
        throw new Error("Invalid JSON");
      },
    },
    { disallowComments: true },
  );
}

export function parseEvent(bytes: Uint8Array): StartEvent | ResultEvent {
  if (bytes.byteLength > 16384) throw new Error("Event exceeds 16 KiB");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  checkKeys(text);
  const data: unknown = JSON.parse(text);
  return z.union([start, result]).parse(data);
}
