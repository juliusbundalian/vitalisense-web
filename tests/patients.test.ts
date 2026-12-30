import { describe, test, expect } from "vitest";
import { fixtures, integration, input, mutation } from "./emulator";
import {
  createPatient,
  getPatient,
  updatePatient,
  listPatients,
} from "../functions/src/patients/profiles";
import { appendHistory, listHistory } from "../functions/src/patients/history";

describe.runIf(integration)("granted patient records", () => {
  if (!integration) return;
  const {
    org,
    admin,
    clinician,
    unassigned,
    context,
    patient,
    foreign,
    member,
    grant,
  } = fixtures();
  const actor = () => context(clinician);
  const profile = { displayName: "Synthetic A", birthDate: "2001-02-03" };
  const denied = { code: "permission-denied" };
  const conflict = { code: "failed-precondition" };
  const create = () => createPatient(actor(), { ...mutation(), profile });
  const entry = {
    kind: "note",
    effectiveAt: "2026-12-27T10:00:00.000Z",
    text: "Original synthetic note",
  };
  const append = (patientId: string, supersedesId?: string) =>
    appendHistory(actor(), {
      ...mutation(),
      patientId,
      entry: {
        ...entry,
        ...(supersedesId ? { supersedesId, text: "Amended" } : {}),
      },
    });
  test("parallel retries create one profile and initial grant", async () => {
    const request = { ...mutation(), profile };
    const [first, second] = await Promise.all([
      createPatient(actor(), request),
      createPatient(actor(), request),
    ]);
    expect(first).toEqual(second);
    expect(first.revision).toBe(1);
    const patientId = first.patientId;
    const access = member(clinician).collection("grants").doc(patientId);
    expect((await access.get()).data()).toMatchObject({
      active: true,
      grantedBy: clinician,
    });
    expect(await getPatient(actor(), { ...input, patientId })).toMatchObject(
      profile,
    );
    await expect(
      createPatient(actor(), {
        ...request,
        profile: { displayName: "Different" },
      }),
    ).rejects.toMatchObject(conflict);
    await access.update({ active: false });
    await expect(createPatient(actor(), request)).rejects.toMatchObject(denied);
  });
  test("admin, unassigned clinician and foreign IDs cannot read charts", async () => {
    for (const uid of [admin, unassigned])
      await expect(
        getPatient(context(uid), { ...input, patientId: patient.id }),
      ).rejects.toMatchObject(denied);
    await expect(
      getPatient(actor(), { ...input, patientId: foreign.id }),
    ).rejects.toMatchObject(denied);
    await expect(
      createPatient(context(admin), { ...mutation(), profile }),
    ).rejects.toMatchObject(denied);
  });
  test("strict profile validation rejects invalid dates and hidden fields", async () => {
    for (const bad of [
      { ...profile, birthDate: "2025-02-29" },
      { ...profile, createdBy: admin },
      { displayName: "  " },
    ])
      await expect(
        createPatient(actor(), { ...mutation(), profile: bad }),
      ).rejects.toMatchObject({ code: "invalid-argument" });
  });
  test("stale edits and unauthorized retries cannot change the profile", async () => {
    const { patientId } = await create();
    const request = {
      ...mutation(),
      patientId,
      expectedRevision: 1,
      patch: { displayName: "Revised" },
    };
    expect(await updatePatient(actor(), request)).toEqual({
      patientId,
      revision: 2,
    });
    expect(await updatePatient(actor(), request)).toEqual({
      patientId,
      revision: 2,
    });
    await expect(
      updatePatient(actor(), { ...request, ...mutation() }),
    ).rejects.toMatchObject(conflict);
    await expect(
      updatePatient(actor(), {
        ...request,
        ...mutation(),
        expectedRevision: 2,
        patch: { createdBy: admin },
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(await getPatient(actor(), { ...input, patientId })).toMatchObject({
      ...profile,
      displayName: "Revised",
      revision: 2,
    });
    await member(clinician)
      .collection("grants")
      .doc(patientId)
      .update({ active: false });
    await expect(updatePatient(actor(), request)).rejects.toMatchObject(denied);
  });
  test("roster pages include only active grants and reject cursor transfer", async () => {
    await create();
    const page = { ...input, limit: 1 };
    const first = await listPatients(actor(), page);
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const request = { ...page, cursor: first.nextCursor };
    await expect(
      listPatients(context(unassigned), request),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      listPatients(actor(), { ...request, limit: 2 }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    const next = await listPatients(actor(), request);
    expect(next.items[0]?.patientId).not.toBe(first.items[0]?.patientId);
    const ids = (await listPatients(actor(), input)).items.map(
      (p) => p.patientId,
    );
    expect(ids).toContain(patient.id);
    expect(ids).not.toContain(foreign.id);
    expect(await listPatients(context(unassigned), input)).toMatchObject({
      items: [],
    });
    await expect(
      listPatients(actor(), { ...input, limit: 101 }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
  test("amendments retain originals, reject foreign entries and paginate tied times", async () => {
    const { patientId } = await create();
    const original = await append(patientId);
    await expect(append(patient.id, original.entryId)).rejects.toMatchObject(
      conflict,
    );
    const amendment = await append(patientId, original.entryId);
    const page = { ...input, patientId, limit: 1 };
    const first = await listHistory(actor(), page);
    const next = await listHistory(actor(), {
      ...page,
      cursor: first.nextCursor,
    });
    const entries = [...first.items, ...next.items];
    expect(entries.map((e) => e.entryId)).toEqual(
      [original.entryId, amendment.entryId].sort().reverse(),
    );
    expect(entries).toContainEqual(expect.objectContaining(entry));
    expect(entries).toContainEqual(
      expect.objectContaining({
        supersedesId: original.entryId,
        text: "Amended",
      }),
    );
    await expect(
      listHistory(actor(), {
        ...page,
        patientId: patient.id,
        cursor: first.nextCursor,
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await member(clinician)
      .collection("grants")
      .doc(patientId)
      .update({ active: false });
    await expect(
      listHistory(actor(), { ...page, cursor: first.nextCursor }),
    ).rejects.toMatchObject(denied);
  });
  test("history retries are idempotent and audit excludes clinical text", async () => {
    const request = { ...mutation(), patientId: patient.id, entry };
    const ctx = actor();
    const first = await appendHistory(ctx, request);
    expect(await appendHistory(actor(), request)).toEqual(first);
    expect((await patient.collection("history").get()).size).toBe(1);
    const record = await org.collection("audit").doc(ctx.requestTrace).get();
    expect(record.get("action")).toBe("appendHistoryV1");
    expect(JSON.stringify(record.data())).not.toContain(entry.text);
    await grant.update({ active: false });
    await expect(appendHistory(actor(), request)).rejects.toMatchObject(denied);
    await grant.update({ active: true });
  });
  test("archive waits for open bindings and freezes writes", async () => {
    const { patientId } = await create();
    const binding = org
      .collection("devices")
      .doc()
      .collection("bindings")
      .doc();
    await binding.set({ orgId: org.id, patientId, validUntil: null });
    const request = {
      ...mutation(),
      patientId,
      expectedRevision: 1,
      patch: { status: "archived" },
    };
    await expect(updatePatient(actor(), request)).rejects.toMatchObject(
      conflict,
    );
    await binding.update({ validUntil: new Date() });
    await updatePatient(actor(), request);
    expect(await getPatient(actor(), { ...input, patientId })).toMatchObject({
      status: "archived",
    });
    await expect(append(patientId)).rejects.toMatchObject(conflict);
    await expect(
      updatePatient(actor(), {
        ...mutation(),
        patientId,
        expectedRevision: 2,
        patch: { displayName: "Revised" },
      }),
    ).rejects.toMatchObject(conflict);
  });
});
