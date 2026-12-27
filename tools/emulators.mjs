import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Keep the CLI's local account and Application Default Credentials out of Functions.
const home = resolve(".firebase/local-home");
const integration = process.argv[2] === "integration";
const smoke = process.argv[2] === "smoke";
const args = [
  smoke || integration ? "emulators:exec" : "emulators:start",
  "--project",
  "demo-vitali-sense",
  "--only",
  "auth,firestore,functions,hosting",
];
if (smoke) args.push("node tests/emulators.mjs");
if (integration)
  args.push(
    "node node_modules/vitest/vitest.mjs run tests/access.test.ts tests/patients.test.ts",
  );
const { status, error } = spawnSync(
  process.execPath,
  [resolve("node_modules/firebase-tools/lib/bin/firebase.js"), ...args],
  {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      FIREBASE_EMULATORS_PATH: join(homedir(), ".cache/firebase/emulators"),
      CI: "true",
      ...(integration && {
        VITALI_INTEGRATION: "1",
        GOOGLE_CLOUD_PROJECT: "demo-vitali-sense",
        FUNCTIONS_EMULATOR_HOST: "127.0.0.1:5001",
      }),
    },
  },
);
if (error) throw error;
process.exitCode = status ?? 1;
