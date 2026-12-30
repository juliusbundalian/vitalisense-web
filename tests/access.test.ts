import { deleteApp } from "firebase/app";
import { createFirebaseClient } from "../web/src/platform/firebase";
import { describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { fixtures, integration, input, mutation } from "./emulator";

import { authorize } from "../functions/src/access/policy";
import {
  getContext,
  inviteMember,
  suspendMember,
  setGrant,
} from "../functions/src/access/members";
describe.runIf(integration)("server-only access", () => {
  if (!integration) return;
  const {
    db,
    auth,
    admin,
    clinician,
    unassigned,
    suspended,
    outsider,
    org,
    patient,
    foreign,
    grant,
    member,
    context,
  } = fixtures();
  const denied = { code: "permission-denied" };
  test("authenticated admin cannot get, list or write directly", async () => {
    const email = admin + "@example.test";
    await auth.createUser({
      uid: admin,
      email,
      password: "Synthetic-only-123",
      emailVerified: true,
    });
    const response = await fetch(
      "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          password: "Synthetic-only-123",
          returnSecureToken: true,
        }),
      },
    );
    expect(response.ok).toBe(true);
    const { idToken } = await response.json();
    expect((await auth.verifyIdToken(idToken)).uid).toBe(admin);
    const headers = {
      Authorization: "Bearer " + idToken,
      "content-type": "application/json",
    };
    const callable = await fetch(
      "http://127.0.0.1:5001/demo-vitali-sense/asia-east1/getContextV1",
      { method: "POST", headers, body: JSON.stringify({ data: input }) },
    );
    expect(callable.status).toBe(403);
    const url =
      "http://127.0.0.1:8080/v1/projects/demo-vitali-sense/databases/(default)/documents/";
    for (const path of [patient.path, patient.parent.path])
      expect((await fetch(url + path, { headers })).status).toBe(403);
    expect(
      (
        await fetch(url + patient.path, {
          method: "PATCH",
          headers,
          body: '{"fields":{}}',
        })
      ).status,
    ).toBe(403);
  });
  test("web sign-in uses the demo emulators, rejects missing attestation and signs out", async () => {
    const uid = randomUUID();
    const email = uid + "@example.test";
    const password = "Synthetic-only-123";
    await auth.createUser({ uid, email, password, emailVerified: true });
    const client = createFirebaseClient();
    try {
      expect((await client.signIn(email, password)).user.uid).toBe(uid);
      await expect(client.getContext()).rejects.toMatchObject({
        code: "functions/permission-denied",
      });
      await client.signOut();
      expect(client.auth.currentUser).toBeNull();
    } finally {
      await deleteApp(client.auth.app);
    }
  });
  test("context derives organization and audits the read", async () => {
    const actor = context(admin);
    expect(await getContext(actor, input)).toMatchObject({
      orgId: org.id,
      roles: ["admin"],
      revision: 1,
    });
    const audit = await org
      .collection("audit")
      .where("requestId", "==", actor.requestTrace)
      .get();
    expect(audit.docs[0]?.data()).toMatchObject({
      actorId: admin,
      action: "getContextV1",
      outcome: "allowed",
    });
  });
  test.each([
    "missing attestation",
    "unverified",
    "missing factor",
    "revoked",
    "wrong uid",
  ])("rejects %s", async (reason) => {
    const ctx = context(clinician);
    ctx.attested = reason !== "missing attestation";
    ctx.verify = async () => {
      if (reason === "revoked") throw Error("revoked");
      return {
        uid: reason === "wrong uid" ? admin : clinician,
        verified: reason !== "unverified",
        secondFactor: reason !== "missing factor",
      };
    };
    await expect(getContext(ctx, input)).rejects.toMatchObject(denied);
  });
  test("rejects suspended and uninvited accounts", async () => {
    for (const uid of [suspended, randomUUID()])
      await expect(getContext(context(uid), input)).rejects.toMatchObject(
        denied,
      );
  });
  test("chart requires clinician role and current grant", async () => {
    for (const uid of [admin, unassigned, outsider])
      await expect(
        authorize(context(uid), "chart", patient.id),
      ).rejects.toMatchObject(denied);
    await expect(
      authorize(context(clinician), "chart", patient.id),
    ).resolves.toMatchObject({ orgId: org.id });
    await grant.update({ active: false });
    await expect(
      authorize(context(clinician), "chart", patient.id),
    ).rejects.toMatchObject(denied);
    await grant.update({ active: true });
  });
  test("denies cross-org targets and self-elevation", async () => {
    for (const [uid, patientId] of [
      [admin, patient.id],
      [outsider, patient.id],
      [clinician, foreign.id],
    ])
      await expect(
        setGrant(context(admin), {
          ...mutation(),
          uid,
          patientId,
          active: true,
        }),
      ).rejects.toMatchObject(denied);
    await expect(
      inviteMember(context(admin), {
        ...mutation(),
        uid: admin,
        email: "self@example.test",
        roles: ["clinician"],
      }),
    ).rejects.toMatchObject(denied);
    await expect(
      setGrant(context(clinician), {
        ...mutation(),
        uid: unassigned,
        patientId: patient.id,
        active: true,
      }),
    ).rejects.toMatchObject(denied);
  });
  test("audit failure withholds context and rolls back the grant", async () => {
    const actor = context(admin);
    await org
      .collection("audit")
      .doc(actor.requestTrace)
      .create({ outcome: "existing" });
    await expect(getContext(actor, input)).rejects.toMatchObject({
      code: "unavailable",
    });
    await expect(
      setGrant(actor, {
        ...mutation(),
        uid: unassigned,
        patientId: patient.id,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(
      (await member(unassigned).collection("grants").doc(patient.id).get())
        .exists,
    ).toBe(false);
  });
  test("grant retries preserve the first revision and removals take effect", async () => {
    const request = {
      ...mutation(),
      uid: unassigned,
      patientId: patient.id,
      active: true,
    };
    const result = await setGrant(context(admin), request);
    expect(result).toMatchObject({ active: true, revision: 1 });
    expect(await setGrant(context(admin), request)).toEqual(result);
    await expect(
      setGrant(context(admin), { ...request, active: false }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    await setGrant(context(admin), {
      ...mutation(),
      uid: unassigned,
      patientId: patient.id,
      active: false,
      expectedRevision: 1,
    });
    await expect(
      authorize(context(unassigned), "chart", patient.id),
    ).rejects.toMatchObject(denied);
  });
  test("failed provisioning stays inactive and retries recover", async () => {
    const uid = randomUUID(),
      email = uid + "@example.test";
    const req = { ...mutation(), uid, email, roles: ["clinician"] };
    const failed = context(admin);
    await expect(inviteMember(failed, req)).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect((await member(uid).get()).get("status")).toBe("pending");
    const events = await org
      .collection("audit")
      .where("traceId", "==", failed.requestTrace)
      .get();
    expect(events.docs.map((doc) => doc.get("outcome")).sort()).toEqual([
      "failed",
      "pending",
    ]);
    expect(
      events.docs.every((doc) => doc.get("requestId") === req.requestId),
    ).toBe(true);
    expect(JSON.stringify(events.docs.map((doc) => doc.data()))).not.toContain(
      email,
    );
    await expect(getContext(context(uid), input)).rejects.toMatchObject(denied);
    await auth.createUser({ uid, email, emailVerified: true });
    await expect(
      inviteMember(context(admin), { ...req, email: "changed@example.test" }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    const anotherUid = randomUUID();
    await expect(
      inviteMember(context(admin), { ...req, uid: anotherUid }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect((await member(anotherUid).get()).exists).toBe(false);
    expect(await inviteMember(context(admin), req)).toMatchObject({
      status: "active",
      revision: 1,
    });
    await suspendMember(context(admin), {
      ...mutation(),
      uid,
      expectedRevision: 1,
    });
    expect((await auth.getUser(uid)).disabled).toBe(true);
    await expect(getContext(context(uid), input)).rejects.toMatchObject(denied);
  });
  test("a new request can correct a pending invitation without reviving the old one", async () => {
    const uid = randomUUID(),
      email = uid + "@example.test";
    const wrong = {
      ...mutation(),
      uid,
      email: "typo@example.test",
      roles: ["clinician"],
    };
    await auth.createUser({ uid, email, emailVerified: true });
    await expect(inviteMember(context(admin), wrong)).rejects.toMatchObject({
      code: "failed-precondition",
    });
    const corrected = { ...wrong, ...mutation(), email };
    expect(await inviteMember(context(admin), corrected)).toMatchObject({
      status: "active",
    });
    await expect(inviteMember(context(admin), wrong)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });
  test("denials log metadata without payloads", async () => {
    const actor = context(clinician);
    await expect(
      getContext(actor, { ...input, orgId: "private-value" }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    const audit = await org.collection("audit").doc(actor.requestTrace).get();
    expect(audit.get("outcome")).toBe("denied");
    expect(JSON.stringify(audit.data())).not.toContain("private-value");
    expect((await db.doc("users/" + clinician).get()).get("orgId")).toBe(
      org.id,
    );
  });
});
