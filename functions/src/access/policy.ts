import { createHash } from "node:crypto";
import type { Auth } from "firebase-admin/auth";
import {
  FieldValue,
  type Firestore,
  type Transaction,
  type DocumentReference,
} from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { audit } from "./audit";

export type Context = {
  db: Firestore;
  auth: Auth;
  uid: string;
  requestTrace: string;
  stage?: string;
  attested: boolean;
  verify: () => Promise<{
    uid: string;
    verified: boolean;
    secondFactor: boolean;
  }>;
};
export const id = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,128}$/)
  .refine((s) => !s.startsWith("__"));
export const version = { schemaVersion: z.literal(1) };
export const mutation = { ...version, requestId: id };
export const revision = z.int().positive();
export const roles = z
  .array(z.enum(["admin", "clinician"]))
  .min(1)
  .max(2)
  .refine((r) => new Set(r).size === r.length);
export const deny = () => new HttpsError("permission-denied", "Access denied");
export const conflict = () =>
  new HttpsError("failed-precondition", "Request conflicts with current state");
export const invalid = () =>
  new HttpsError("invalid-argument", "Invalid request");
export const unavailable = () =>
  new HttpsError("unavailable", "Service unavailable");

export type Scope = {
  org: DocumentReference;
  orgId: string;
  uid: string;
  member: DocumentReference;
  roles: z.infer<typeof roles>;
  revision: number;
};
type Permission = "context" | "admin" | "clinician" | "chart";
async function check(
  tx: Transaction,
  ctx: Context,
  permission: Permission,
  patientId?: string,
): Promise<Scope> {
  const directory = await tx.get(ctx.db.doc("users/" + ctx.uid));
  const orgId = directory.get("orgId");
  if (directory.get("status") !== "active" || !id.safeParse(orgId).success)
    throw deny();
  const org = ctx.db.doc("organizations/" + orgId);
  const member = org.collection("members").doc(ctx.uid);
  const organization = await tx.get(org);
  const record = await tx.get(member);
  const assigned = roles.safeParse(record.get("roles"));
  if (
    organization.get("status") !== "active" ||
    record.get("status") !== "active" ||
    !assigned.success ||
    !revision.safeParse(record.get("revision")).success
  )
    throw deny();
  if (
    permission !== "context" &&
    !assigned.data.includes(permission === "chart" ? "clinician" : permission)
  )
    throw deny();
  if (permission === "chart") {
    if (!patientId || !id.safeParse(patientId).success) throw invalid();
    const grant = await tx.get(member.collection("grants").doc(patientId));
    if (grant.get("active") !== true) throw deny();
  }
  return {
    org,
    orgId,
    uid: ctx.uid,
    member,
    roles: assigned.data,
    revision: record.get("revision"),
  };
}

export async function run<T>(
  ctx: Context,
  action: string,
  permission: Permission,
  operation: (
    tx: Transaction,
    scope: Scope,
  ) => Promise<{
    result: T;
    target?: DocumentReference;
    requestId?: string;
    pending?: boolean;
  }>,
  patientId?: string,
) {
  let org: DocumentReference | undefined;
  try {
    if (!ctx.attested || !id.safeParse(ctx.uid).success) throw deny();
    const identity = await ctx.verify().catch(() => {
      throw deny();
    });
    if (
      identity.uid !== ctx.uid ||
      identity.verified !== true ||
      identity.secondFactor !== true
    )
      throw deny();
    return await ctx.db.runTransaction(async (tx) => {
      const scope = await check(tx, ctx, permission, patientId);
      org = scope.org;
      const { result, target, requestId, pending } = await operation(tx, scope);
      audit(
        ctx,
        action,
        org,
        pending ? "pending" : "allowed",
        target?.path ?? scope.member.path,
        tx,
        requestId,
      );
      return result;
    });
  } catch (error) {
    try {
      await audit(ctx, action, org, "denied", null);
    } catch {
      throw unavailable();
    }
    throw error instanceof HttpsError ? error : unavailable();
  }
}

export function authorize(
  ctx: Context,
  action: Permission,
  patientId?: string,
) {
  return run(
    ctx,
    action,
    action,
    async (_tx, scope) => ({ result: scope }),
    patientId,
  );
}

export function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid();
  return parsed.data;
}
const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");

export async function receipt<T>(
  tx: Transaction,
  scope: Scope,
  action: string,
  input: { requestId: string },
  write: () => Promise<{ result: T; target: DocumentReference }>,
  onReplay?: (result: T) => Promise<void>,
) {
  const key = digest([scope.uid, action, input.requestId]);
  const ref = scope.org.collection("requests").doc(key);
  const saved = await tx.get(ref);
  const inputDigest = digest(input);
  if (saved.exists) {
    if (saved.get("inputDigest") !== inputDigest) throw conflict();
    const result = saved.get("result") as T;
    await onReplay?.(result);
    return {
      result,
      requestId: input.requestId,
      target: scope.org.firestore.doc(saved.get("resourceRef")),
    };
  }
  const { result, target } = await write();
  tx.create(ref, {
    schemaVersion: 1,
    actorUid: scope.uid,
    action,
    inputDigest,
    resourceRef: target.path,
    result,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { result, target, requestId: input.requestId };
}
