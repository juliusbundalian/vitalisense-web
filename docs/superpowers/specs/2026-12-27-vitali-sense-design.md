# Vitali-Sense | Architecture for review

Draft • 27 December 2026 • [Delivery roadmap](../plans/2026-12-27-vitali-sense.md)

## Decision summary

**Confirmed** — Medical professionals use a Firebase web platform. The Waveshare ESP32-S3 A7670E device determines when a patient session starts. Each session lasts **30 seconds**. LTE and Wi-Fi must support authenticated uploads, retries and recovery. The website supports device pairing. Pairing does not initiate capture.

**Recommended for approval** — One capture ID per attempt, one immutable result per usable completed attempt, server-controlled patient binding, and session-level history. Use a separate small start event so an online clinician can see that capture began. Support delayed delivery independently of whether offline starts are later approved. No always-on sampling feed or remote start channel.

**Builder review assumptions pending confirmation**

- Use one clinician-confirmed binding per attempt on shared hardware. The clinician identifies the patient, the device controls start. A second attempt requires another confirmation. Multi-session assignments would require a different reuse policy.
- Without either event, return “No device event received”. The server cannot tell whether capture occurred. Tracking expected sessions would require a separate scheduling or reservation record.
- The proposed build covers the web platform, Firebase services, simulator and interface contract. The firmware team owns trigger logic, sensor processing, on-device security and buffering. Joint bench verification is a separate milestone.

**Inspection** — The supplied directory was empty, including hidden entries other than directory markers. No Git repository, manifests, Firebase project mapping, firmware, tests, UI assets or local instructions were present. No conclusion about remote resources. All paths below are proposals. No installation, initialization, deployment or integration is authorized by this draft.

## 1. Scope and success

A credentialed professional signs in, finds an authorized patient, checks history and device assignment, observes a device-initiated attempt and reviews its quality, measurements and progression across visits. Staff can correct demographics and append history amendments without overwriting prior observations. Staff can identify a missing upload without treating it as a normal result.

| Source supplied by team | Capture contract | Evidence still needed |
|---|---|---|
| MAX30102 | Heart rate in bpm, peripheral oxygen saturation in %, PPG as signal input | Firmware algorithms, valid signal coverage, contact and motion flags, waveform need |
| MAX30205 | Skin temperature in °C, with measurement site metadata | Placement, stabilization within the window and calibration |
| Grove GSR via ADS1115 | Raw ADC counts with gain and calibration metadata, or conductance in µS only with an approved conversion | Sampling, electrodes, scale and baseline protocol |
| Derived analysis | Separate experimental stress estimate or unavailable | Reference population, repeat sessions, method and validation |

A 30-second recording is a duration requirement. It provides no guarantee any particular metric is valid. Keep unavailable values explicit. Do not infer core temperature, diagnosis or mental state. Start all metrics as unvalidated for this device and protocol. Only an approved evidence register tied to firmware, algorithm and protocol versions can change a metric's validation label. Distinguish source, technical quality and validation independently in every response, graph and future export.

Out of scope now include patient accounts, alarms, continuous telemetry, visual design, full pages, production AI, clinical clearance and production deployment. Defer file uploads and raw waveform retention until there is a purpose, size budget, access policy and retention period.

## 2. Approaches and boundaries

| Option | Benefit | Cost and decision |
|---|---|---|
| Static web app with callable clinical API | Central patient checks and application-level read audit, small browser contract | More round trips and polling. Recommended for short sessions. |
| Static web app with direct Firestore listeners and server writes | Faster status updates, fewer API handlers | Rules and queries must align, per-view audit needs separate design. Revisit only if measured freshness requires it. |
| Server-rendered application | Useful for public, indexed content or server-render requirements | Additional runtime and session handling with limited benefit for a private tool. Defer. |

Recommend **React + strict TypeScript + Vite** for a static application on Firebase Hosting. Vue with TypeScript and Vite is equally compatible if team experience favors Vue. React is the working choice for component tooling and future chart integration. Keep rendering isolated from typed services so framework and chart decisions stay reversible. Use the modular Firebase Web SDK, Node.js TypeScript Functions v2, Admin SDK, one runtime validator such as Zod, npm workspaces, Vitest, Firebase CLI and Emulator Suite. Select supported runtime versions and pin a lockfile at implementation. No global state package, component kit, chart library, SSR service or message broker initially.

    Browser on Hosting → Firebase Auth + App Check → callable Functions → Firestore
    ESP32-S3 on Wi-Fi or LTE → signed HTTPS Function → same session service → Firestore
    Future authorized analysis → bounded data selection → provider adapter → reviewed insights

Only Functions access patient data. Separate device, clinical and administration handlers with dedicated runtime identities and least practical IAM. IAM alone does not express patient assignments. Centralize policy tests and restrict repository methods by validated scope. Keep Functions near the approved Firestore region. Use local emulators with synthetic fixtures first. Later isolate staging and production projects, credentials and budgets. Functions deployment needs Blaze approval. Choose data location before resource creation. Storage stays disabled unless approved.

## 3. Identity and access

Propose one organization per pilot user and one organization per registered device. Use opaque IDs. Never trust an organization, role or patient supplied by the device. A trusted operator bootstraps the first administrator with documented identity checks. Invite and verify professionals, require verified email and membership, block self-granted access. An uninvited Auth account has zero application access. Propose MFA before real data, subject to identity provider and cost review. Firebase TOTP requires Authentication with Identity Platform. Verify the required factor in the authenticated session server-side.

| Principal | Allowed | Explicit boundary |
|---|---|---|
| Organization admin | Invite, suspend, manage grants, register, rotate and revoke devices | No chart access by role alone. Require independent approval for own access or role changes. |
| Clinician | Create patient with initial self-grant, read and update granted charts, append history, pair and unpair devices, bind paired devices, compare sessions, review insights | No other charts, grants, direct measurement edits or device keys |
| Device | Read its own opaque binding and upload signed events | No patient identifiers, chart reads, admin credentials or browser login |
| Unassigned or suspended | Sign out and seek support | Deny all clinical actions |

Require Firebase ID token, revocation check, verified identity, active membership and role on each callable, plus active patient grant on chart operations. Derive organization from server directory. Validate both resources on binding. Recheck authority inside mutation transactions. Enforce App Check on callables after staging verification, with debug tokens confined to development. It supplements user authentication. Devices use a separate protocol.

Default deny all Firestore client reads, lists and writes at every path including new collections. Deny Storage client access if introduced. Admin SDK bypasses Rules, so test server authorization independently. Audit successful reads before returning data, writes atomically with changes, and denied attempts with sanitized metadata. On audit failure withhold clinical responses. Restrict audit access and prohibit edits via product endpoints. Audit logs contain sensitive metadata. Never log clinical bodies, names, secrets or tokens.

Use memory-only browser auth for shared workstations, idle sign-out by approved policy, no PHI in URLs, persistent caches or analytics. On logout stop polls, discard pending responses, clear in-memory records and sign out. On suspension disable membership first, revoke refresh tokens and disable the Auth account where appropriate. Return generic access errors without revealing another patient's existence.

## 4. Firestore model

All times are Firestore timestamps in UTC unless specified. API times use RFC 3339 UTC with milliseconds. Use random opaque document IDs, schemaVersion on records, server-created timestamps and revision numbers on editable records. Below, O means organizations/{orgId}, P means O/patients/{patientId}, D means O/devices/{deviceId}. A slash after a document introduces a subcollection.

| Document path | Essential fields and relationships |
|---|---|
| users/{uid} | orgId, status, provisionedAt. Private routing directory linked to Auth UID |
| O | name, status, policyVersion |
| O/members/{uid} | roles[], status, verifiedBy, revision |
| O/members/{uid}/grants/{patientId} | active, grantedBy, grantedAt, revokedAt. Primary roster index |
| P | displayName, optional birthDate as local date, status, revision, createdBy, updatedAt |
| P/history/{entryId} | kind, effectiveAt, text, authorUid, createdAt, supersedesId optional. Append only |
| deviceDirectory/{deviceId} | orgId, activeKeyId, publicKey, status. Global lookup for device verification |
| deviceDirectory/{deviceId}/nonces/{nonceHash} | keyId, expiresAt. Server only, short-lived replay receipts |
| D | model, firmwareVersion, status, activeBindingId nullable, lastSeenAt, revision |
| D/pairings/{pairingId} | clinicianUid, challengeDigest, state, createdAt, expiresAt, confirmedAt, endedAt. No patient data. D.activePairingId identifies the exclusive current pairing |
| D/bindings/{bindingId} | orgId, pairingId, patientId, validFrom, validUntil nullable, assignedBy, claimedSessionId nullable, startBy, revision. Immutable patient target |
| D/attempts/{sessionId} | bindingId, state, startDigest, resultDigest, startedAt, startReceivedAt, resultReceivedAt, resultRef, reasonCode. Unique per device |
| P/sessions/{recordId} | deviceId, bindingId, sessionId, startedAt, endedAt, durationMs, receivedAt, clockQuality, firmwareVersion, protocolVersion, metrics map, quality flags |
| P/annotations/{id} | recordId, kind, authorUid, reason, createdAt. Preserve original, exclude invalidated results in analysis |
| P/insights/{insightId} | sourceRecordIds, historyRevisionRefs, methodVersion, evidence, limitations, status, reviewerUid, reviewedAt, generatedAt |
| O/audit/{eventId} | actorId, action, targetRef, outcome, requestId, at. No payload |
| O/requests/{requestKey} | actorUid, action, inputDigest, resourceRef, createdAt for retryable clinical mutations |

Derive recordId from a stable hash of the device and session tuple with unambiguous encoding. Use create-only writes and transactionally link result and attempt. Store one small summary per session, never arrays of all visits on a patient. Each metric contains value or null, unit, quality, unavailableReason, methodVersion, sampleCount and validation status assigned by server. Keep stress and AI outputs separate from sensor metrics.

**Consistency** — Keep deviceDirectory status authoritative for authentication and mirror it to D only in the same transaction. Invalidate credentials on revocation. Make clinical mutations idempotent by hashing the actor, operation and request ID into requestKey. Use an event digest of the exact stored body bytes for device retries. Compare the frozen common fields across start and result separately. A retry reuses the same event body even after a firmware upgrade.

**Queries** — Page active grants by document ID, then fetch those patient profiles only. Use patient-scoped history ordered by effectiveAt and ID descending, sessions by startedAt and ID descending over [from,to), and insights by generatedAt. Resolve live status through current binding and latest attempt filtered by bindingId ordered by startedAt descending. Index active grants, bindingId + startedAt, and active bindings by patientId + validUntil for server collection-group lookup scoped by orgId field on each binding. Exempt text, metric payloads, evidence and digests from indexing when unused. Verify composite indexes in staging. Default 25, cap 100, opaque cursors tied to scope and filters. Reauthorize every page.

**Analytics** — Compare two authorized records within one patient. Return absolute changes only for comparable units, methods and acceptable quality. Show individual session points and gaps, with elapsed time, local display timezone and UTC ordering. Suppress comparisons across incompatible protocols or invalidations. Use bounded queries first, aggregate only after measuring demand. At 100 devices × 20 sessions/day, expect 2,000 results/day and 60,000 in 30 days, plus attempts, audit and retries. At 2-second polling for 30 seconds that adds about 30,000 status calls/day. Measure reads, index costs and audit writes before approving this example cadence.

**Lifecycle** — Archive blocks new assignments and capture. Resolve open bindings before archive. Approve separate retention periods for charts, queued device data, deduplication receipts, logs, backups and insights. Keep replay protection through the accepted upload window. Use explicit recursive deletion and verification, including grants, related attempts, files and derived records, subject to holds. A parent delete leaves subcollections behind.

## 5. Device protocol v1

### Web device pairing

**Confirmed feature** — An authorized professional can pair a physical device from the website and see its pairing status. The proposed mechanism is cloud-mediated over the device's existing Wi-Fi or LTE connection. It does not require browser Bluetooth. The confirmation method depends on the hardware.

**Proposed workflow**

1. An administrator enrolls the unit and its public key once. A clinician selects **Pair device** and scans a QR label or types the device ID. The label contains only an opaque identifier. A copied label cannot approve a pairing.
2. The server checks active membership, organization, device registration and availability. Reserve one pending request per device for a proposed two minutes. Return a pending state and expiry. Rate-limit attempts. Keep the browser free of device credentials.
3. In pairing mode the device requests the pending challenge through signed HTTPS. Require local confirmation on the physical unit before it signs the one-time challenge bound to the device and pairing ID. Bench-test an available button or another deliberate physical input. Only accept proof for the current unexpired request. Atomically consume the challenge and establish one active pairing. Recheck both parties' authorization. If the board lacks suitable input, review an alternative possession check before implementation.
4. The website shows device identity, paired status and last contact separately. A paired unit may be offline. Let the clinician cancel a pending request, retry after expiry or unpair. Show busy without revealing another clinician or patient. Do not allow another user to take over an active pairing.
5. The paired clinician selects an authorized patient and confirms a separate session binding. Pairing alone grants no chart access. The device still initiates the 30-second session. The same pairing may cover successive patient confirmations during one working session.
6. On unpair or logout, prevent new bindings and cancel unused reservations. Keep an already claimed attempt tied to its original patient for delayed delivery. Block reuse until the terminal event arrives or startBy plus 30 seconds passes, whichever comes first. Close the binding at that boundary and keep its history. Use a server-enforced pairing lease (proposed 30 minutes, renewable by the same active clinician) for browser loss. Allow audited administrator release for a stranded device. Revocation overrides pairing immediately. Audit pairing transitions without recording challenge values.

### Device identity and signed requests

**Provisioning proposal** — Bench-test an on-device generated P-256 signing key with protected storage and a maintained signing library. An authorized operator verifies the physical unit and public-key fingerprint over a trusted provisioning link, registers the public key and verifies possession with a signed challenge before activation. Keep private keys off the server. Rotate by re-enrollment and invalidate the previous key, revoke lost units immediately. Require certificate and hostname verification on both transports. Validate the actual Waveshare board, modem TLS path, secure boot, flash protection, entropy and clock bootstrap before adopting this profile. No fleet-wide shared password or Firebase service-account file.

Use an HTTPS onRequest Function at a fixed origin. Propose [HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421.html) with ecdsa-p256-sha256, key ID, created time and fresh nonce. Cover method, target URI, content type and SHA-256 Content-Digest of the exact bytes. Verify digest and signature, reject unknown keys, stale requests and nonce reuse. Store nonce receipts per key in a server-only collection with atomic create and expiry beyond the acceptance window. Test canonical URL through the actual deployed proxy. Re-sign each retry with a fresh nonce and time while retaining original event bytes. Proposed ±5-minute request skew is independent of measurement age. Require trusted clock sync before uploading. Bound body size before parsing, apply per-device throttling, cap instances and monitor anonymous traffic costs.

| POST path | Request body | Successful reply |
|---|---|---|
| /v1/pairing/pending | schemaVersion, deviceId | 200 with pending pairingId, challenge and expiresAt or no pending request. Issue a fresh challenge per poll and invalidate the prior one. Stop polling while confirming |
| /v1/pairing/confirm | schemaVersion, deviceId, pairingId, challenge in signed body after local confirmation | 200 paired or idempotent receipt for same proof. Never reactivate a closed pairing |
| /v1/binding | schemaVersion, deviceId, proposedSessionId | 200 with bindingId or null, serverTime, startBy and binding revision. No patient data |
| /v1/sessions/start | common envelope | 201 accepted with sessionId, state and receivedAt |
| /v1/sessions/result | common envelope plus outcome, durationMs, endedAt, metrics, flags and optional failureCode | 201 stored with sessionId, disposition and receivedAt |

Common envelope contains schemaVersion 1, deviceId matching key, bindingId, random sessionId persisted before capture, startedAt, clockQuality, firmwareVersion and protocolVersion. Freeze these fields across both events. No patientId. One event per request, application/json, proposed limit 16 KiB. Reject unknown fields, duplicate keys, invalid types, nonfinite numbers, wrong units, impossible percentages outside 0–100, negative counts and malformed IDs. Firmware-specific engineering limits require a versioned fixture agreement. Never silently clamp or discard unusual values as clinical outliers.

**Example test vector** — Synthetic session S1 on device D1 with binding B1 starts at 10:00:00.000Z and ends at 10:00:30.000Z on the same UTC date. Monotonic duration is 30000 ms, HR 74 bpm with good technical quality, SpO₂ null due to motion, temperature 33.2 °C, GSR 812 counts with gain metadata. Expected one result, missing SpO₂ shown as unavailable and no stress score. Labels here abbreviate wire IDs and metric objects.

**Sequence and ownership**

1. A clinician confirms the physical device against the patient for one attempt. Require release of any prior active association by an authorized clinician, then create a fresh binding only if no other binding is active. Set startBy to five minutes after confirmation for simulation. Require active pairing at claim time. The device persists a random proposedSessionId before requesting the binding. Atomically claim it for that ID. Repeat lookups for the same ID are safe, other IDs cannot use it. Require matching sessionId on every event and a start before startBy. Expiry prevents new starts, while delayed uploads remain eligible by capture time. Release unused or finished bindings explicitly. Require fresh binding retrieval before each start for the pilot. Only the device decides when to begin. No website start command. Offline starts with cached bindings require separate approval for wrong-patient risk.
2. At device start, use the claimed ID as sessionId, persist the envelope, queue start immediately and capture for 30 seconds on a monotonic clock without waiting for an HTTP round trip. Prevent overlapping local attempts. Measure wall time separately. Website status reflects received events only. Poll while actively observing, back off after the expected end and stop on terminal status, navigation or logout. A missing result after a proposed 60 seconds means awaiting sync, never completion or clinical distress.
3. A complete result requires a 30000 ms capture in initial fixtures. Agree timing tolerance with firmware before the bench gate. Interrupted attempts carry outcome aborted, elapsed time and failureCode, with no chart metrics. A complete window with no usable signals records an unusable attempt. A partial set of good metrics may be stored with explicit missing reasons. If timing is uncertain, end inconsistent, interval crosses reassignment or binding is unknown, hold for review outside clinical charts. Store only reason, identifiers and digest on server, retain payload in protected device queue pending resolution. No automatic relabeling. Reject revoked devices outright.
4. Within a Firestore transaction read device status, key, binding interval, patient status and attempt. Derive patient from binding valid throughout capture. Accept delayed results for a closed interval only when trusted timestamps prove containment and policy permits. Proposed pilot age limit 24 hours. Use start-inclusive and end-exclusive intervals, allowing capture to end at release. A result can arrive first and establish the terminal attempt. A late matching start fills missing event metadata only. The same event digest returns 200 duplicate with original disposition, different content under the same event ID returns 409 conflict. Never move a terminal state backwards. Record audit and result atomically. Retain attempts at least as long as accepted retries. Check repeat receipts before age checks after authentication.
5. Use a bounded encrypted persistent queue with integrity checks, wear testing and reset recovery. Remove an event only after matching durable accepted or duplicate acknowledgement. Hold uncertain events for authorized reconciliation or explicit discard per retention policy. Stop new attempts when full and report locally. Resume interrupted captures as aborted on restart. Retry timeouts, 429 and 5xx with exponential backoff and jitter, respecting Retry-After. Retry over either network. Never generate a new session ID for transport failure.

| Failure | Device response |
|---|---|
| 400 malformed, 413 oversized, 422 validation | Retain for investigation, no retry loop |
| 401 signature, clock or replay | Resync trusted time or renew credentials, then sign afresh |
| 403 revoked or disabled | Stop transmission and require operator action |
| 409 conflict or 422 review required | Isolate attempt, surface reason code to authorized support, never redirect to current patient |
| 429 or 503 | Back off, preserve queue |

Return stable code, retryable flag and correlation ID on errors. No stack traces or patient details. A held event is not acknowledged as stored. Resolve via verified recovery of original binding/time evidence or discard and repeat the session. Keep expired events out of charts.

## 6. Professional API and frontend contracts

Use versioned Firebase callables. All patient reads require an active grant including historical reads. A released association remains readable only through the original authorized chart. All inputs carry schemaVersion 1. Mutations also carry requestId, editable records require expectedRevision. Store actor-scoped request receipts and compare input digest in the write transaction. On retry reauthorize before returning the original reference. Use invalid-argument, unauthenticated, permission-denied, failed-precondition, aborted, resource-exhausted and unavailable as applicable. Return safe error details and trace ID. Reconcile Auth invite failures with an inactive membership until provisioning succeeds.

| Callable group | Input → output | Scope |
|---|---|---|
| getContextV1 | none → membership and capabilities | active member |
| inviteMemberV1, suspendMemberV1, setGrantV1 | verified invitation details or uid, roles or patientId and active → status, revision | admin, no self-elevation |
| createPatientV1, updatePatientV1 | profile or patientId and allowed patch → patientId, revision | clinician, self-grant on create |
| listPatientsV1, getPatientV1 | page or patientId → authorized roster page or profile | clinician |
| appendHistoryV1, listHistoryV1 | patientId and entry or page → entryId or history page | clinician |
| registerDeviceV1, confirmKeyV1, revokeDeviceV1 | deviceId and key metadata, proof or reason → challenge or status | admin, rotate through same registration flow |
| beginPairingV1 | deviceId → pairingId, state, expiresAt | clinician in device organization |
| getPairingV1, cancelPairingV1, renewPairingV1, unpairDeviceV1 | deviceId, pairingId → state, expiresAt, lastSeenAt | initiating clinician, admin may force release with reason |
| bindDeviceV1, releaseDeviceV1 | patientId, deviceId, pairingId, revision → bindingId and interval | clinician with patient grant and own active pairing for new bindings |
| getSessionStatusV1 | patientId, deviceId, bindingId → latest attempt, timestamps, sync state or no event received | clinician, verify full tuple |
| listSessionsV1, compareSessionsV1 | patientId and time range with page or two record IDs → quality-aware series or deltas | clinician |
| annotateSessionV1 | patientId, recordId, kind, reason → annotationId | clinician |
| requestInsightV1, reviewInsightV1, listInsightsV1 | patientId and source IDs, review action or page → draft reference, status or page | future, disabled until approved |

Use domain services behind typed client interfaces. Auth state owns identity only. Patient selection scopes requests. Discard stale responses on patient switches. Model idle, capturing, awaiting sync, aborted, unusable, received, unavailable and access-lost states without prescribing layout. Do not derive successful capture from a browser timer. Server API owns time filters, provenance and comparison eligibility. Presenters own formatting, localization and future accessible chart alternatives. Defer navigation, branding, components, chart interactions and responsive breakpoints to UI/UX handoff.

## 7. Experimental analysis

Start with deterministic per-metric comparisons. Defer stress until a justified method, consent basis, baseline, artifact handling and minimum usable evidence are approved. Version every estimate separately and label experimental. No default normal ranges or invented stress thresholds.

For later AI, require explicit clinician request and renewed scope checks. Build a minimal structured input from permitted comparable sessions and approved history facts. Treat free text as untrusted and exclude identifiers. Do not send data to any provider in this phase. A provider-independent adapter returns observations with source references, uncertainty and limitations. Reject unsupported figures, invented references, diagnostic or treatment claims and empty evidence. Save only validated drafts with source versions. Require clinician review, track accept or dismiss, mark stale after correction and keep AI status visible after review. Do not write generated content into measurement fields or trigger care actions. Failure leaves charts available.

Before enabling a model, approve data processing, retention, region and vendor terms, validation protocol, subgroup and artifact tests, clinician review process, cost ceilings, rollback and monitoring. Evaluate against synthetic and then separately authorized reference cases. Measure unsupported assertions, missing-data behavior, numeric consistency and reviewer disagreement. Require zero invented citations or diagnoses in the release test set. This is a test gate, not clinical validation.

## 8. Decisions and dependencies

| Timing | Decision owner and evidence |
|---|---|
| Fixed now | Product — Firebase, professional-only access, device-led 30-second sessions, no privileged credentials on hardware, no production changes |
| Review now | Product and engineering — callable-only access, React stack, one pilot organization per user, clinician grants, device binding confirmation and online start prerequisite |
| Before connecting hardware | Firmware — local pairing input, device label, pairing-mode polling, start trigger, physical identity check, clock quality, timing tolerances, overlap, calibration, algorithms, network and key tests, offline duration, queue size, PPG need |
| Before UI integration | UX and clinicians — roster workflow, status freshness, error recovery, chart ranges, timezone, accessibility, review and experimental labels |
| Before cloud work | Owner — budget, region, IAM, MFA provider, audit access, expected sessions and concurrent observers |
| Before real records | Privacy, security and clinical leads — jurisdiction, intended use, consent or other authority, retention and deletion, backup restore, incident plan, clinical review and validation evidence. No compliance claim. |

## Technical references

- [Firestore Rules and server bypass](https://firebase.google.com/docs/firestore/security/rules-query)
- [App Check enforcement](https://firebase.google.com/docs/app-check/cloud-functions)
- [Callable request context](https://firebase.google.com/docs/functions/callable)
- [Atomic transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Index design](https://firebase.google.com/docs/firestore/best-practices)
- [TOTP prerequisites](https://firebase.google.com/docs/auth/web/totp-mfa)
- [Hosting](https://firebase.google.com/docs/hosting)
- [Session revocation](https://firebase.google.com/docs/auth/admin/manage-sessions)
- [Functions billing and emulation](https://firebase.google.com/docs/functions/get-started)
- [ESP32-S3 security capabilities](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/security/security.html)
- [Aggregation options](https://firebase.google.com/docs/firestore/solutions/aggregation)
- [Subcollection deletion](https://firebase.google.com/docs/firestore/manage-data/delete-data)
