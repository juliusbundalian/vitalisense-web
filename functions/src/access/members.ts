import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { audit } from "./audit";
import {
  type Context,
  run,
  parse,
  version,
  mutation,
  revision,
  id,
  roles,
  deny,
  conflict,
  receipt,
  unavailable,
} from "./policy";

export function getContext(ctx: Context, input: unknown) {
  return run(ctx, "getContextV1", "context", async (_tx, scope) => {
    parse(z.strictObject(version), input);
    const { orgId, roles, revision } = scope;
    return {
      result: {
        orgId,
        roles,
        revision,
        capabilities: {
          manageMembers: roles.includes("admin"),
          clinical: roles.includes("clinician"),
        },
      },
    };
  });
}

const grantSchema = z.strictObject({
  ...mutation,
  uid: id,
  patientId: id,
  active: z.boolean(),
  expectedRevision: revision.optional(),
});
export function setGrant(ctx: Context, input: unknown) {
  const action = "setGrantV1";
  return run(ctx, action, "admin", async (tx, scope) => {
    const data = parse(grantSchema, input);
    const { uid, patientId, active, expectedRevision } = data;
    const member = scope.org.collection("members").doc(uid);
    const patient = scope.org.collection("patients").doc(patientId);
    const target = member.collection("grants").doc(patientId);
    const staff = await tx.get(member);
    const chart = await tx.get(patient);
    const directory = await tx.get(ctx.db.doc("users/" + uid));
    if (
      uid === ctx.uid ||
      staff.get("status") !== "active" ||
      directory.get("status") !== "active" ||
      directory.get("orgId") !== scope.orgId ||
      !roles.parse(staff.get("roles")).includes("clinician") ||
      !chart.exists
    )
      throw deny();
    return receipt(tx, scope, action, data, async () => {
      const previous = await tx.get(target);
      if (
        previous.exists
          ? previous.get("revision") !== expectedRevision
          : expectedRevision !== undefined
      )
        throw conflict();
      if (active && chart.get("status") !== "active") throw conflict();
      const result = { active, revision: (expectedRevision ?? 0) + 1 };
      const now = FieldValue.serverTimestamp();
      tx.set(
        target,
        {
          schemaVersion: 1,
          ...result,
          ...(active
            ? { grantedBy: ctx.uid, grantedAt: now, revokedAt: null }
            : { revokedAt: now, revokedBy: ctx.uid }),
        },
        { merge: true },
      );
      return { result, target };
    });
  });
}

const inviteSchema = z.strictObject({
  ...mutation,
  uid: id,
  email: z.email().max(254),
  roles,
});
export async function inviteMember(ctx: Context, input: unknown) {
  const action = "inviteMemberV1";
  const reservation = await run(ctx, action, "admin", async (tx, scope) => {
    const data = parse(inviteSchema, input);
    const { uid, requestId } = data;
    if (uid === ctx.uid) throw deny();
    const target = scope.org.collection("members").doc(uid);
    const directory = ctx.db.doc("users/" + uid);
    const member = await tx.get(target);
    const user = await tx.get(directory);
    if (user.exists && user.get("orgId") !== scope.orgId) throw deny();
    const matches =
      member.get("verifiedBy") === ctx.uid &&
      member.get("invitationId") === requestId;
    const reserved = await receipt(
      tx,
      scope,
      "reserveInvitation",
      data,
      async () => {
        if (
          user.exists ||
          (member.exists && member.get("status") !== "pending")
        )
          throw deny();
        // A fresh request can correct a pending invitation. Only verified accounts get a routing entry.
        tx.set(target, {
          schemaVersion: 1,
          status: "pending",
          revision: 0,
          roles: data.roles,
          verifiedBy: ctx.uid,
          invitationId: requestId,
          createdAt: FieldValue.serverTimestamp(),
        });
        return { target, result: { uid } };
      },
      async () => {
        if (!matches || member.get("status") === "suspended") throw deny();
      },
    );
    return {
      ...reserved,
      pending: member.get("status") !== "active",
      result: { org: scope.org, invitation: data },
    };
  });
  const { org, invitation } = reservation;
  const provisioning = { ...ctx, stage: "-provision" };
  try {
    const account = await ctx.auth.getUser(invitation.uid).catch((error) => {
      if (error.code === "auth/user-not-found") throw conflict();
      throw unavailable();
    });
    if (
      account.disabled ||
      !account.emailVerified ||
      account.email !== invitation.email
    )
      throw conflict();
  } catch (error) {
    await audit(
      provisioning,
      action,
      org,
      "failed",
      null,
      undefined,
      invitation.requestId,
    );
    throw error;
  }
  return run(provisioning, action, "admin", async (tx, scope) => {
    const target = scope.org.collection("members").doc(invitation.uid);
    const directory = ctx.db.doc("users/" + invitation.uid);
    const member = await tx.get(target);
    const user = await tx.get(directory);
    if (
      scope.orgId !== org.id ||
      (user.exists && user.get("orgId") !== scope.orgId) ||
      member.get("verifiedBy") !== ctx.uid ||
      member.get("invitationId") !== invitation.requestId ||
      member.get("status") === "suspended"
    )
      throw deny();
    return receipt(tx, scope, action, invitation, async () => {
      if (
        member.get("status") !== "pending" ||
        user.exists ||
        JSON.stringify(member.get("roles")) !== JSON.stringify(invitation.roles)
      )
        throw conflict();
      const result = { status: "active", revision: 1 };
      tx.update(target, result);
      tx.create(directory, {
        schemaVersion: 1,
        orgId: scope.orgId,
        status: "active",
        provisionedAt: FieldValue.serverTimestamp(),
      });
      return { target, result };
    });
  });
}

const suspendSchema = z.strictObject({
  ...mutation,
  uid: id,
  expectedRevision: revision,
});
export async function suspendMember(ctx: Context, input: unknown) {
  const action = "suspendMemberV1";
  const result = await run(ctx, action, "admin", async (tx, scope) => {
    const data = parse(suspendSchema, input);
    const target = scope.org.collection("members").doc(data.uid);
    const directory = ctx.db.doc("users/" + data.uid);
    const member = await tx.get(target);
    const user = await tx.get(directory);
    if (
      data.uid === ctx.uid ||
      !member.exists ||
      user.get("orgId") !== scope.orgId
    )
      throw deny();
    return receipt(tx, scope, action, data, async () => {
      if (
        member.get("revision") !== data.expectedRevision ||
        member.get("status") !== "active"
      )
        throw conflict();
      const result = {
        status: "suspended",
        revision: data.expectedRevision + 1,
        uid: data.uid,
      };
      tx.update(target, { status: result.status, revision: result.revision });
      tx.update(directory, { status: result.status });
      return { target, result };
    });
  });
  try {
    await ctx.auth.revokeRefreshTokens(result.uid);
    await ctx.auth.updateUser(result.uid, { disabled: true });
  } catch {
    throw unavailable();
  }
  return result;
}
