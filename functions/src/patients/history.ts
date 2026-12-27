import { FieldPath, FieldValue, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import {
  type Context,
  id,
  mutation,
  deny,
  conflict,
  receipt,
} from "../access/policy";
import { chart, page, pagination } from "./grants";

const entry = z.strictObject({
  kind: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
  effectiveAt: z.iso.datetime({ precision: 3 }),
  text: z.string().trim().min(1).max(8000),
  supersedesId: id.optional(),
});

export function appendHistory(ctx: Context, input: unknown) {
  const action = "appendHistoryV1";
  return chart(
    ctx,
    action,
    z.strictObject({ ...mutation, patientId: id, entry }),
    input,
    async (tx, scope, patient, data) => {
      const current = await tx.get(patient);
      if (!current.exists) throw deny();
      const history = patient.collection("history");
      const operation = await receipt(tx, scope, action, data, async () => {
        if (current.get("status") !== "active") throw conflict();
        const { supersedesId, effectiveAt } = data.entry;
        if (supersedesId && !(await tx.get(history.doc(supersedesId))).exists)
          throw conflict();
        const target = history.doc();
        tx.create(target, {
          schemaVersion: 1,
          ...data.entry,
          effectiveAt: Timestamp.fromDate(new Date(effectiveAt)),
          authorUid: scope.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
        return { target, result: { entryId: target.id } };
      });
      return operation.result;
    },
  );
}

export function listHistory(ctx: Context, input: unknown) {
  return chart(
    ctx,
    "listHistoryV1",
    z.strictObject({ ...page, patientId: id }),
    input,
    async (tx, scope, patient, data) => {
      if (!(await tx.get(patient)).exists) throw deny();
      const { position, next } = await pagination(
        tx,
        scope,
        patient.path,
        data,
      );
      let query = patient
        .collection("history")
        .orderBy("effectiveAt", "desc")
        .orderBy(FieldPath.documentId(), "desc")
        .limit(data.limit + 1);
      if (position) query = query.startAfter(position.time, position.id);
      const docs = (await tx.get(query)).docs;
      const items = docs.slice(0, data.limit).map((doc) => {
        const { kind, text, effectiveAt, createdAt, authorUid, supersedesId } =
          doc.data();
        return {
          entryId: doc.id,
          kind,
          text,
          effectiveAt: effectiveAt.toDate().toISOString(),
          createdAt: createdAt.toDate().toISOString(),
          authorUid,
          ...(supersedesId ? { supersedesId } : {}),
        };
      });
      const last = docs[data.limit - 1];
      const nextCursor =
        docs.length > data.limit && last
          ? next({ id: last.id, time: last.get("effectiveAt") })
          : null;
      return { items, nextCursor };
    },
  );
}
