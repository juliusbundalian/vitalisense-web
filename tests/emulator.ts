import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, afterAll } from "vitest";

const projectId = "demo-vitali-sense";
export const integration = process.env.VITALI_INTEGRATION === "1";
export function emulator() {
  if (!integration) return;
  const required = {
    GCLOUD_PROJECT: projectId,
    GOOGLE_CLOUD_PROJECT: projectId,
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    FUNCTIONS_EMULATOR_HOST: "127.0.0.1:5001",
  };
  for (const [key, value] of Object.entries(required))
    if (process.env[key] !== value)
      throw Error("Expected local demo setting " + key);
  const app = initializeApp({ projectId }, randomUUID());
  const db = getFirestore(app);
  const auth = getAuth(app);
  afterAll(() => db.terminate());
  return { db, auth };
}
export function fixtures() {
  const local = emulator()!;
  const { db, auth } = local;
  const org = db.collection("organizations").doc();
  const other = db.collection("organizations").doc();
  const admin = randomUUID(),
    clinician = randomUUID(),
    unassigned = randomUUID(),
    suspended = randomUUID(),
    outsider = randomUUID();
  const patient = org.collection("patients").doc();
  const foreign = other.collection("patients").doc();
  const member = (uid: string) => org.collection("members").doc(uid);
  const grant = member(clinician).collection("grants").doc(patient.id);
  beforeAll(async () => {
    const batch = db.batch();
    for (const o of [org, other])
      batch.set(o, { status: "active", policyVersion: 1 });
    for (const uid of [admin, clinician, unassigned, suspended, outsider]) {
      const o = uid === outsider ? other : org;
      const status = uid === suspended ? "suspended" : "active";
      batch.set(db.doc("users/" + uid), { orgId: o.id, status });
      batch.set(o.collection("members").doc(uid), {
        status,
        roles: uid === admin ? ["admin"] : ["clinician"],
        revision: 1,
      });
    }
    for (const p of [patient, foreign])
      batch.set(p, { status: "active", displayName: "Synthetic", revision: 1 });
    batch.set(grant, { active: true });
    await batch.commit();
  });
  const context = (uid: string) => ({
    db,
    auth,
    uid,
    attested: true,
    verify: async () => ({ uid, verified: true, secondFactor: true }),
    requestTrace: randomUUID(),
  });
  return {
    ...local,
    org,
    other,
    admin,
    clinician,
    unassigned,
    suspended,
    outsider,
    patient,
    foreign,
    member,
    grant,
    context,
  };
}
export const input = { schemaVersion: 1 };
export const mutation = () => ({ ...input, requestId: randomUUID() });
