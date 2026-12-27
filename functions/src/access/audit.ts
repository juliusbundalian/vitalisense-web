import {
  FieldValue,
  type DocumentReference,
  type Transaction,
} from "firebase-admin/firestore";
import type { Context } from "./policy";

export function audit(
  ctx: Context,
  action: string,
  org: DocumentReference | undefined,
  outcome: "allowed" | "denied" | "pending" | "failed",
  targetRef: string | null,
  tx?: Transaction,
  requestId?: string,
) {
  const events = org
    ? org.collection("audit")
    : ctx.db.collection("accessDenials");
  const event = events.doc(ctx.requestTrace + (ctx.stage ?? ""));
  const data = {
    schemaVersion: 1,
    actorId: ctx.uid || null,
    action,
    outcome,
    targetRef,
    traceId: ctx.requestTrace,
    requestId: requestId ?? ctx.requestTrace,
    at: FieldValue.serverTimestamp(),
  };
  if (tx) tx.create(event, data);
  else return event.create(data);
}
