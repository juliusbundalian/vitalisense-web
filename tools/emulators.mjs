import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Keep the CLI's local account and Application Default Credentials out of Functions.
const home = resolve(".firebase/local-home");
const smoke = process.argv[2] === "smoke";
const args = [
  smoke ? "emulators:exec" : "emulators:start",
  "--project",
  "demo-vitali-sense",
  "--only",
  "auth,firestore,functions,hosting",
];
if (smoke) args.push("node tests/emulators.mjs");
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
    },
  },
);
if (error) throw error;
process.exitCode = status ?? 1;
