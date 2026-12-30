import {
  FieldValue,
  Timestamp,
  type Transaction,
  type DocumentReference,
} from "firebase-admin/firestore";
import { z } from "zod";
import {
  type Scope,
  type Context,
  id,
  deny,
  invalid,
  run,
  version,
} from "../access/policy";

export function initialGrant(tx: Transaction, scope: Scope, patientId: string) {
  tx.create(scope.member.collection("grants").doc(patientId), {
    schemaVersion: 1,
    active: true,
    revision: 1,
    grantedBy: scope.uid,
    grantedAt: FieldValue.serverTimestamp(),
    revokedAt: null,
  });
}

export function chart<T extends { patientId: string }, R>(
  ctx: Context,
  action: string,
  schema: z.ZodType<T>,
  input: unknown,
  operation: (
    tx: Transaction,
    scope: Scope,
    patient: DocumentReference,
    data: T,
  ) => Promise<R>,
) {
  const parsed = schema.safeParse(input);
  return run(
    ctx,
    action,
    "chart",
    async (tx, scope) => {
      if (!parsed.success) throw invalid();
      const data = parsed.data;
      const target = scope.org.collection("patients").doc(data.patientId);
      const result = await operation(tx, scope, target, data);
      return {
        target,
        result,
        ...("requestId" in data && typeof data.requestId === "string"
          ? { requestId: data.requestId }
          : {}),
      };
    },
    parsed.data?.patientId,
  );
}

export const page = {
  ...version,
  limit: z.int().min(1).max(100).default(25),
  cursor: id.optional(),
};
export async function pagination(
  tx: Transaction,
  scope: Scope,
  query: string,
  data: { limit: number; cursor?: string | undefined },
) {
  const cursors = scope.member.collection("cursors");
  const filter = JSON.stringify([query, data.limit]);
  let position: { id: string; time?: Timestamp } | undefined;
  if (data.cursor) {
    const saved = await tx.get(cursors.doc(data.cursor));
    if (
      !saved.exists ||
      saved.get("filter") !== filter ||
      saved.get("expiresAt").toMillis() <= Date.now()
    )
      throw invalid();
    position = saved.get("position");
  }
  return {
    position,
    next: (last: { id: string; time?: Timestamp }) => {
      const cursor = cursors.doc();
      tx.create(cursor, {
        schemaVersion: 1,
        position: last,
        filter,
        expiresAt: Timestamp.fromMillis(Date.now() + 15 * 60 * 1000),
      });
      return cursor.id;
    },
  };
}

export async function checkInitialGrant(
  tx: Transaction,
  scope: Scope,
  patientId: string,
) {
  const grant = await tx.get(scope.member.collection("grants").doc(patientId));
  if (grant.get("active") !== true) throw deny();
}
