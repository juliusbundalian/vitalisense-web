import assert from "node:assert/strict";
const project = "demo-vitali-sense";
const local = async (port, path) =>
  fetch("http://127.0.0.1:" + port + path, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
assert.equal(process.env.GCLOUD_PROJECT, project);
assert.equal(
  (await local(9099, "/emulator/v1/projects/" + project + "/config")).status,
  200,
);
const path = "/v1/projects/" + project + "/databases/(default)/documents/test";
assert.equal((await local(8080, path)).status, 403);
assert.equal(
  (
    await fetch("http://127.0.0.1:8080" + path, {
      method: "POST",
      body: '{"fields":{}}',
      headers: { "content-type": "application/json" },
    })
  ).status,
  403,
);
assert.match(await (await local(5002, "/")).text(), /Vitali-Sense/);
assert.equal(
  (await local(5001, "/" + project + "/us-central1/unregistered")).status,
  404,
);
console.log(
  "Auth, denied Firestore reads and writes, Hosting and Functions checked locally.",
);
