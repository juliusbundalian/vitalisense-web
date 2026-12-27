# Vitali-Sense

Vitali-Sense is a local development workspace for synthetic, device-initiated 30-second sessions. The React root deliberately renders nothing. Functions exposes local staff context, invitation, suspension, grants, patient profiles and append-only history.

## Local setup

Use Node 24, npm 11 and a JDK on PATH (tested with Java 21, prefer 25 for future CLI updates). From the repository root run `npm ci`. Native dependencies may need a compiler and Python if prebuilt binaries are unavailable. The first emulator run may download the Firestore emulator.

| Command | Purpose |
|---|---|
| `npm run check` | Strict TypeScript, Vitest and both workspace builds |
| `npm run format:check` | Check source formatting |
| `npm run test:integration` | Run access and patient tests against isolated demo emulators |
| `npm run smoke` | Build, start the four emulators, verify them and shut down |
| `npm run emulators` | Keep local emulators running until Ctrl+C |
| `npm run dev` | Start the empty Vite development shell on loopback |

Use the npm scripts. They select the demo-vitali-sense project, isolate the CLI home and use loopback for Auth (9099), Firestore (8080), Functions (5001) and Hosting (5002). Firestore rules deny every direct client operation. No login, secrets, live aliases or environment files are required. Keep patient data out of this workspace. Never deploy this scaffold.

## Local access and patient records

The emulator suite seeds two organizations. The callable handlers require verified identity, a second factor, App Check and current membership. Tests inject verification results for successful calls. Real enforcement and composite indexes require separate staging verification. Invitations activate an existing, verified Auth account matching the supplied UID and email. A failed provisioning attempt leaves a pending membership for retry.

Use schemaVersion 1 and a unique requestId per mutation. Create a patient with a profile containing displayName and optional birthDate (YYYY-MM-DD). Edit with patientId, expectedRevision and a patch. A status of archived requires all bindings to be closed. Archived charts stay readable with a grant and reject further edits or history entries. History entries use kind, effectiveAt (UTC milliseconds), text and optional supersedesId. Roster and history pages accept limit (default 25, maximum 100) and an opaque cursor from the previous page. Cursors expire after 15 minutes and belong to the issuing member and query.

## Session contract

[Tests](tests/session.test.ts) contain synthetic wire examples. The shared [parser](packages/contracts/src/session.ts) accepts UTF-8 JSON bytes up to 16 KiB. A start contains only the common envelope. A result adds an outcome, elapsed milliseconds, end time and flags. Complete attempts require all four channels, including explicit unavailable reasons for missing readings. Aborts carry a failure code without metrics. Timing, IDs, units, quality codes and GSR gain metadata are simulator conventions pending firmware validation.

Parsing does not prove identity, authorization, usable signal or clinical validity. Later ingestion must verify signatures against the original bytes, check route and event kind, enforce assignment and handle uncertain clocks before storage.

See the [architecture](docs/superpowers/specs/2026-12-27-vitali-sense-design.md) and [roadmap](docs/superpowers/plans/2026-12-27-vitali-sense.md).
The firebase-tools tar override addresses a development dependency advisory. Recheck it when updating the CLI. Only the local emulator workflow is tested.
