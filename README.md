# Vitali-Sense

Vitali-Sense is a development workspace for synthetic, device-initiated 30-second sessions. The React root deliberately renders nothing. Functions exposes local staff context, invitation, suspension, grants, patient profiles and append-only history.

## Local setup

Use Node 24.12 or later in the Node 24 series, npm 11 and a JDK on PATH (tested with Java 21, prefer 25 for future CLI updates). From the repository root run `npm ci`. Native dependencies may need a compiler and Python if prebuilt binaries are unavailable. The first emulator run may download the Firestore emulator.

| Command | Purpose |
|---|---|
| `npm run check` | Strict TypeScript, Vitest and both workspace builds |
| `npm run format:check` | Check source formatting |
| `npm run test:integration` | Run access and patient tests against isolated demo emulators |
| `npm run smoke` | Build, start the four emulators, verify them and shut down |
| `npm run emulators` | Keep local emulators running until Ctrl+C |
| `npm run dev` | Start the Vite shell with local emulators on loopback |
| `npm run dev:firebase` | Connect the development shell to the vitali-sense Firebase project |

The emulator scripts select the demo-vitali-sense project, isolate the CLI home and use loopback for Auth (9099), Firestore (8080), Functions (5001) and Hosting (5002). Firestore rules deny every direct client operation. Emulator runs require no login, secrets or environment files. Keep patient data out of this workspace. Never deploy this scaffold.

## Firebase development project

The registered web app is vitali-sense-dev in project vitali-sense. Its default Firestore database and the Functions region are asia-east1 (Taiwan). The web client defaults to the demo emulators, including for normal builds. Use the explicit dev:firebase command for cloud development. The React shell renders an empty page while the UI is pending.

For a new checkout, retrieve the public web configuration with `firebase apps:sdkconfig WEB 1:910081463125:web:a44ac510f016159004d5dc --project vitali-sense`. Map its fields into the ignored file web/.env.development.local.

```dotenv
VITE_FIREBASE_PROJECT_ID=vitali-sense
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_CHECK_SITE_KEY=
```

Enable Email/Password in Firebase Authentication before testing cloud sign-in. The SDK keeps authentication in memory. The web client supports an optional reCAPTCHA Enterprise site key for App Check. Cloud context requests require App Check, verified email, MFA, an active staff membership and deployed Functions. Deployment and billing are deferred.

## Local access and patient records

The emulator suite seeds two organizations. The callable handlers require verified identity, a second factor, App Check and current membership. Tests inject verification results for successful calls. Real enforcement and composite indexes require separate staging verification. Invitations activate an existing, verified Auth account matching the supplied UID and email. A failed provisioning attempt leaves a pending membership for retry.

Use schemaVersion 1 and a unique requestId per mutation. Create a patient with a profile containing displayName and optional birthDate (YYYY-MM-DD). Edit with patientId, expectedRevision and a patch. A status of archived requires all bindings to be closed. Archived charts stay readable with a grant and reject further edits or history entries. History entries use kind, effectiveAt (UTC milliseconds), text and optional supersedesId. Roster and history pages accept limit (default 25, maximum 100) and an opaque cursor from the previous page. Cursors expire after 15 minutes and belong to the issuing member and query.

## Session contract

[Tests](tests/session.test.ts) contain synthetic wire examples. The shared [parser](packages/contracts/src/session.ts) accepts UTF-8 JSON bytes up to 16 KiB. A start contains only the common envelope. A result adds an outcome, elapsed milliseconds, end time and flags. Complete attempts require all four channels, including explicit unavailable reasons for missing readings. Aborts carry a failure code without metrics. Timing, IDs, units, quality codes and GSR gain metadata are simulator conventions pending firmware validation.

Parsing does not prove identity, authorization, usable signal or clinical validity. Later ingestion must verify signatures against the original bytes, check route and event kind, enforce assignment and handle uncertain clocks before storage.

See the [architecture](docs/superpowers/specs/2026-12-27-vitali-sense-design.md) and [roadmap](docs/superpowers/plans/2026-12-27-vitali-sense.md).
The firebase-tools tar override addresses a development dependency advisory. Recheck it when updating the CLI. Only the local emulator workflow is tested.
