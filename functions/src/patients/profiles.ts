import {
  FieldPath,
  FieldValue,
  type DocumentSnapshot,
} from "firebase-admin/firestore";
import { z } from "zod";
import {
  type Context,
  run,
  parse,
  version,
  mutation,
  id,
  revision,
  receipt,
  deny,
  conflict,
} from "../access/policy";
import {
  chart,
  initialGrant,
  checkInitialGrant,
  page,
  pagination,
} from "./grants";

const profile = z.strictObject({
  displayName: z.string().trim().min(1).max(160),
  birthDate: z.iso.date().optional(),
});
const createSchema = z.strictObject({ ...mutation, profile });
const editSchema = z.strictObject({
  ...mutation,
  patientId: id,
  expectedRevision: revision,
  patch: profile
    .partial()
    .extend({ status: z.literal("archived").optional() })
    .refine((p) => Object.keys(p).length > 0),
});

function view(doc: DocumentSnapshot) {
  if (!doc.exists) throw deny();
  const { displayName, birthDate, status, revision } = doc.data()!;
  return {
    patientId: doc.id,
    displayName,
    ...(birthDate ? { birthDate } : {}),
    status,
    revision,
  };
}
export function createPatient(ctx: Context, input: unknown) {
  const action = "createPatientV1";
  return run(ctx, action, "clinician", async (tx, scope) => {
    const data = parse(createSchema, input);
    const operation = await receipt(
      tx,
      scope,
      action,
      data,
      async () => {
        const target = scope.org.collection("patients").doc();
        const result = { patientId: target.id, revision: 1 };
        const now = FieldValue.serverTimestamp();
        tx.create(target, {
          schemaVersion: 1,
          ...data.profile,
          revision: 1,
          status: "active",
          createdBy: scope.uid,
          createdAt: now,
          updatedAt: now,
        });
        initialGrant(tx, scope, target.id);
        return { target, result };
      },
      (result) => checkInitialGrant(tx, scope, result.patientId),
    );
    return operation;
  });
}

export function getPatient(ctx: Context, input: unknown) {
  return chart(
    ctx,
    "getPatientV1",
    z.strictObject({ ...version, patientId: id }),
    input,
    async (tx, _scope, target) => view(await tx.get(target)),
  );
}

export function updatePatient(ctx: Context, input: unknown) {
  const action = "updatePatientV1";
  return chart(
    ctx,
    action,
    editSchema,
    input,
    async (tx, scope, target, data) => {
      const current = await tx.get(target);
      if (!current.exists) throw deny();
      const operation = await receipt(tx, scope, action, data, async () => {
        if (
          current.get("status") !== "active" ||
          current.get("revision") !== data.expectedRevision
        )
          throw conflict();
        if (data.patch.status === "archived") {
          const open = ctx.db
            .collectionGroup("bindings")
            .where("orgId", "==", scope.orgId)
            .where("patientId", "==", target.id)
            .where("validUntil", "==", null)
            .limit(1);
          if (!(await tx.get(open)).empty) throw conflict();
        }
        const result = {
          patientId: target.id,
          revision: data.expectedRevision + 1,
        };
        tx.update(target, {
          ...data.patch,
          revision: result.revision,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { target, result };
      });
      return operation.result;
    },
  );
}

export function listPatients(ctx: Context, input: unknown) {
  return run(ctx, "listPatientsV1", "clinician", async (tx, scope) => {
    const data = parse(z.strictObject(page), input);
    const { position, next } = await pagination(tx, scope, "roster", data);
    let query = scope.member
      .collection("grants")
      .where("active", "==", true)
      .orderBy(FieldPath.documentId())
      .limit(data.limit + 1);
    if (position) query = query.startAfter(position.id);
    const grants = (await tx.get(query)).docs;
    const refs = grants
      .slice(0, data.limit)
      .map((g) => scope.org.collection("patients").doc(g.id));
    const docs = refs.length ? await tx.getAll(...refs) : [];
    const items = docs.map(view);
    const nextCursor =
      grants.length > data.limit
        ? next({ id: grants[data.limit - 1]!.id })
        : null;
    return { result: { items, nextCursor } };
  });
}
