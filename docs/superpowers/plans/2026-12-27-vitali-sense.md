# Vitali-Sense Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver an authorized clinician workflow for device-initiated 30-second patient sessions, from capture to reviewed trends.

**Architecture:** A static client calls policy-enforcing Firebase Functions. Devices submit signed events to a separate HTTP handler sharing the same Firestore domain services.

**Tech Stack:** Proposed React, Vite, strict TypeScript, Firebase Web and Admin SDKs, Functions v2, Auth, App Check, Firestore, Hosting, Zod, Vitest and Firebase Emulator Suite.

**Spec:** [Architecture and contracts](../specs/2026-12-27-vitali-sense-design.md)

## Global Constraints

- Approved for Phase 1 only. Later implementation requires separate approval.
- One device-initiated 30-second session per attempt. No browser start command.
- Synthetic data and local emulators first. No privileged Firebase credentials on devices.
- No final UI, visual system, raw waveform archive, model integration or production deployment in this phase.
- No medical diagnosis. Preserve quality, validation, experimental and AI provenance separately.
- Proposed protocol constants in the spec are simulator defaults pending hardware review.

## Review Focus

1. A reused device reconnects after reassignment. A new patient must never inherit an old result (T5).
2. A result reaches the server before start and is retried concurrently. One record remains (T5).
3. A clinician loses access mid-session. The next request fails and browser state clears (T2, T7).
4. A 30-second attempt contains no usable signal. No zero or stress value is fabricated (T1, T6).
5. A delayed response from patient A arrives while B is selected. B's data stays intact (T7).

---

## Phase 0 · Review before development

- [ ] Product signs off on the patient confirmation procedure, permissions and offline-start policy in the spec.
- [ ] Engineering reviews storage estimates, signing feasibility and test vectors with firmware. Record unresolved hardware values as simulator-only.
- [x] Confirm the working folder is the intended new repository and approve Git initialization or provide the existing repository before the first development commit.
- [x] Approve the local-only milestone separately from future hardware, UI and cloud work.

**Exit** — A recorded decision for each pilot assumption and permission to begin the selected tasks. No application changes are part of this review.

## Proposed file ownership

```text
docs/
  superpowers/           review documents
  protocols/             wire examples, firmware agreement and bench reports
  operations/            access, recovery, privacy and release procedures
packages/contracts/      dependency-light validators and public DTO types
functions/src/
  access/                policy and auditing
  patients/              profiles, histories and grants
  devices/               keys, pairing, binding and signed ingress
  sessions/              atomic event handling and comparison
  insights/              disabled analysis interface
  index.ts               callable and HTTP exports only
web/src/
  platform/              Firebase initialization and auth lifecycle
  features/              patient, monitoring and analysis presenters
  views/                 reserved for approved UI work
tools/simulator/         synthetic signed events and fault injection
tests/                   emulator integration and cross-package cases
firebase.json            local services, Hosting output and SPA rewrite
firestore.rules          deny all client access
firestore.indexes.json   query indexes and exclusions
```

Use npm workspaces at root. Bundle shared contracts into the Functions build and verify that an isolated build resolves them without workspace links. Never import backend modules into the browser. Store only public client configuration in web build variables. Keep test credentials local and ignored. Use a demo project ID, explicit emulator hosts and fail closed if an emulator is missing. Add no live project aliases initially.

## Verification convention

Each task names proposed files relative to root. Add the corresponding tests before implementation. Set up the minimal test runner in T1 and emulator harness in T2 before the first red check in each. Build Functions before emulator checks once exports exist. Each backend task updates functions/src/index.ts and firestore.indexes.json when it adds handlers or indexed queries. For each red check, confirm the named assertion or absent feature caused the failure. A broken environment does not count. After each green check, run type checks and the accumulated suite, review the diff and commit only that task's files in the approved repository. Completed steps are checked below.

## Phase 1 · Local contracts

### Task 1: Session contract and workspace

**Requires** Phase 0  
**Files** `package.json, tsconfig.json, package-lock.json, .gitignore, packages/contracts/{package.json,src/session.ts}, tests/session.test.ts`  
**Interface** parseEvent(bytes) → StartEvent | ResultEvent or validation error

- [x] Write the failing tests. Accept the spec fixture, preserve null with reason, reject patientId, wrong units, duplicate JSON keys, nonfinite values and a 29-second complete result. Accept an explicitly aborted attempt.
- [x] Run `npx vitest run tests/session.test.ts` and verify the expected failure.
- [x] Set up the local runner, strict types and versioned allowlist. Keep wire parsing separate from clinical validation.
- [x] Repeat the same command. All named cases must pass.
- [x] Review and commit the contracts changes with their tests.

## Phase 2 · Access and patient records

### T2 · Server-only data access

**Requires** T1  
**Files** `firebase.json, firestore.rules, firestore.indexes.json, functions/{package.json,src/index.ts,src/access/policy.ts,src/access/audit.ts,src/access/members.ts}, tests/access.test.ts`  
**Interface** authorize(context, action, patientId?) → Scope or denial. Expose context and member callables from §6.

- [ ] Write the failing tests. Deny direct reads, writes and lists even for admins. Deny absent attestation, disabled membership, revoked tokens, unverified accounts, cross-organization IDs and self-promotion. A grant removed before the next call blocks it. Fail closed on audit error.
- [ ] Run `npx firebase emulators:exec --project demo-vitali-sense --only auth,firestore,functions "npx vitest run tests/access.test.ts"` and verify the expected failure.
- [ ] Add local Auth, Functions and Firestore emulators. Seed two synthetic organizations. Test factor, revocation and App Check verification through injected verifiers and reserve real token enforcement for staging. Implement inactive invitation recovery and sanitized audit.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the access changes with their tests.

### T3 · Granted patient records

**Requires** T2  
**Files** `functions/src/patients/{profiles,history,grants}.ts, tests/patients.test.ts`  
**Interface** §6 chart callables → Patient, HistoryEntry or scoped Page<T>

- [ ] Write the failing tests. Create once under a retried request, verify initial grant, reject changed input under the same key, stale revision, cross-patient amendment and cursor reuse. Confirm history retains the original.
- [ ] Run `npx firebase emulators:exec --project demo-vitali-sense --only auth,firestore,functions "npx vitest run tests/patients.test.ts"` and verify the expected failure.
- [ ] Implement transactional receipts, roster pagination, profile updates, history and archive checks. Add required indexes and register exports.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the patients changes with their tests.

## Phase 3 · Device trust and capture

### T4 · Device registration and binding

**Requires** T3  
**Files** `functions/src/devices/{registry,binding,verify}.ts, tools/simulator/sign.ts, docs/protocols/v1.md, tests/device.test.ts`  
**Interface** verifySignedRequest(rawRequest) → DeviceScope. Binding and registration operations follow §§5–6.

- [ ] Write the failing tests. Reject unknown, replaced and revoked keys, modified bodies, reused nonces, stale signatures, oversized requests, overlapping bindings, concurrent claims with different session IDs, expired start windows and mismatched grants. Confirm binding reply contains no patient details.
- [ ] Run `npx firebase emulators:exec --project demo-vitali-sense --only auth,firestore,functions "npx vitest run tests/device.test.ts"` and verify the expected failure.
- [ ] Document exact wire fixtures and error mappings. Implement challenge enrollment, key rotation, nonce receipts, rate limits and binding transactions. Use ephemeral simulator keys only.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the device changes with their tests.

### T4a · Web device pairing

**Requires** T4 and the proposed confirmation method in §5 for simulation  
**Files** `functions/src/devices/pairing.ts`, `tools/simulator/pair.ts`, `web/src/features/devices/pairing.ts`, `tests/pairing.test.ts`  
**Interface** Pairing callables and signed device requests in §§5–6. The client exposes pending, paired, busy, expired, cancelled and released states with connectivity shown separately.

- [ ] Test that a scanned or typed ID alone cannot pair. Reject cross-organization requests, expired proof, replay after release and concurrent claims by two clinicians. Verify a single winner.
- [ ] Run `npx firebase emulators:exec --project demo-vitali-sense --only auth,firestore,functions "npx vitest run tests/pairing.test.ts"` and verify failure.
- [ ] Implement the reservation, signed simulator confirmation, lease, cancellation and audited release. Require the caller's active pairing for new bindings. Add a framework-independent web service using injected callable transport.
- [ ] Repeat the command. Verify pairing creates no patient link or capture. Unpair blocks new bindings while a delayed claimed result retains its original target.
- [ ] Review and commit the pairing changes and tests.

### T5 · Atomic session ingestion

**Requires** T4a  
**Files** `functions/src/devices/http.ts, functions/src/sessions/{ingest,status}.ts, tools/simulator/replay.ts, tests/ingest.test.ts`  
**Interface** ingest(scope, event) → Receipt or typed error. getSessionStatusV1 returns scoped state.

- [ ] Write the failing tests. Send result before start and ten parallel retries. Assert one immutable chart entry. Change one metric under the same ID and expect conflict. Reassign A to B, retry A and verify zero records for B. Test crossing the boundary, power loss, aborted, missing and late uploads.
- [ ] Run `npx firebase emulators:exec --project demo-vitali-sense --only auth,firestore,functions "npx vitest run tests/ingest.test.ts"` and verify the expected failure.
- [ ] Implement the transaction in §5, request handling, retry dispositions, original receipt lookup and status derivation. Simulate loss of the successful response and reconnect over a second transport.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the ingest changes with their tests.

## Phase 4 · Clinical interpretation

### T6 · History and comparisons

**Requires** T5  
**Files** `functions/src/sessions/{queries,compare,annotations}.ts, tests/trends.test.ts`  
**Interface** listSessionsV1 → Page<Session>, compareSessionsV1 → Comparison, annotateSessionV1 → annotationId

- [ ] Write the failing tests. Verify equal timestamps paginate without loss, daylight saving changes preserve order, invalidated or incomparable readings suppress deltas, all-bad signals produce no usable result and a missing value never becomes zero.
- [ ] Run `npx firebase emulators:exec --project demo-vitali-sense --only auth,firestore,functions "npx vitest run tests/trends.test.ts"` and verify the expected failure.
- [ ] Implement bounded queries, effective annotations, evidence labels and per-metric comparisons. Test two comparable synthetic readings of 74 and 79 bpm yield +5 bpm.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the trends changes with their tests.

## Phase 5 · Web integration boundary

### T7 · Headless clinician workflows

**Requires** T6  
**Files** `web/{package.json,vite.config.ts,src/platform/firebase.ts,src/platform/auth.ts,src/features/patients/service.ts,src/features/monitoring/presenter.ts}, tests/web.test.ts`  
**Interface** observeSession(selection, onState) → unsubscribe. Typed callable adapters use §6.

- [ ] Write the failing tests. Test logout during polling, denied refresh, patient switch during a slow response, no events with unknown capture status, missing start, late completion, unavailable data and status timeout. Verify no patient data survives logout or appears in persisted storage.
- [ ] Run `npx vitest run tests/web.test.ts` and verify the expected failure.
- [ ] Connect the pairing service to authenticated callables. Test cancel, retry, unpair, expiry and logout during confirmation. Implement sign-in and sign-out services, request cancellation, patient selection, history, comparison and monitor states using fake clocks. Verify the client module builds without server credentials. Leave layout entirely open.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the web changes with their tests.

## Phase 6 · Optional analysis

### T8 · Disabled insight contract

**Requires** T6 and clinical review of intended output  
**Files** `packages/contracts/src/insight.ts, functions/src/insights/policy.ts, tests/insight.test.ts`  
**Interface** checkDraft(draft, allowedSourceIds) → ReviewableDraft or rejection

- [ ] Write the failing tests. Reject missing evidence, unknown sources, unsupported numbers and diagnostic fixture text. Verify no network call, no score for inadequate evidence and stale results after annotation.
- [ ] Run `npx vitest run tests/insight.test.ts` and verify the expected failure.
- [ ] Use fixtures and a disabled adapter only. Define reviewer state transitions, evidence checks and experimental provenance. Do not expose production generation endpoints. Require separate evaluation before using any model.
- [ ] Repeat the same command. All named cases must pass.
- [ ] Review and commit the insight changes with their tests.


## Phase 7 · Integration gates

These are separate future workstreams. Start each only when its inputs exist. T8 is optional and does not block core monitoring.

| Workstream | Requires | Deliverable and acceptance |
|---|---|---|
| Board verification | T5, board, firmware, approved test environment | docs/protocols/bench.md records firmware versions, signature interoperability, clock drift, capture duration, calibration evidence and queue capacity. Demonstrate physical pairing confirmation, cancellation and re-pairing over Wi-Fi and LTE, transport failover, reboot, full queue, expired binding, invalid certificate and lost acknowledgement. Reconcile capture IDs with stored records. No silent loss or duplicate charts. |
| UI integration | T7, approved UI/UX | Add views against the existing interfaces. Test keyboard access, readable quality labels, chart alternatives, stale data and patient switching. Confirm that visual changes require no schema migration. |
| Isolated staging | T7, cloud authorization, location and budget | docs/operations/staging.md records deployed index checks, real MFA and App Check enforcement, IAM review, HTTPS signature verification, isolated Hosting rewrite and rollback. Exercise synthetic concurrent observers, measure p95 upload-to-display and cost per session against agreed targets. No production data. |
| Release review | All applicable gates above, security and clinical owners | docs/operations/readiness.md records access review, retention and purge rehearsal, backup restore, anonymized incident drill, rollback owner, support procedure and clinical limitations. Explicit decision required before real patient use or deployment. |

## Acceptance walkthrough

- [ ] In the emulator, provision clinician C with patient A and no access to patient B. Verify an administrator without a clinical grant cannot read A.
- [ ] Pair the simulated device from the web service, confirm physical approval on the simulator and verify the device is paired without starting a measurement.
- [ ] Confirm A's device association. Submit a device start and a synthetic result 30 seconds later. Confirm the session appears once, with quality and measurement timestamps.
- [ ] Repeat after losing connectivity, then reassign the device. Replay the original payload and confirm B's chart remains unchanged.
- [ ] Compare two authorized sessions. Confirm unavailable SpO₂ stays missing, experimental results are distinguishable and no AI output is required.
- [ ] Remove C's grant, repeat a read and inspect the sanitized audit record. Sign out and verify all patient state clears.

The first meaningful milestone ends at T5. It proves patient attribution, access boundaries and synchronization with synthetic data before any dashboard or hardware dependency.
