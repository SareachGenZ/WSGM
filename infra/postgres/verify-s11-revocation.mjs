import assert from "node:assert/strict";

export async function verifyReportRevocation({ call, createExport, signIn, revoke, loadSession }) {
  const requester = await signIn();
  const paths = [];
  for (const format of ["CSV", "XLSX", "PDF"]) {
    const path = await createExport(requester, format);
    const file = await call(path + "/download", requester, "POST");
    assert.equal(file.status, 200);
    assert.match(file.headers.get("cache-control"), /no-store/);
    assert.ok(file.headers.get("content-disposition")?.endsWith("." + format.toLowerCase() + '"'));
    const bytes = Buffer.from(await file.arrayBuffer());
    if (format === "CSV") assert.ok(bytes.toString("utf8").includes("Wedding gift summary"));
    if (format === "XLSX") assert.equal(bytes.readUInt32LE(), 0x04034b50);
    if (format === "PDF") assert.equal(bytes.toString("ascii", 0, 5), "%PDF-");
    paths.push(path);
  }
  console.log("PASS AT-13 delegated administrator downloaded completed CSV, XLSX and PDF");
  assert.equal((await revoke()).status, 200);
  async function denied(user, status) {
    for (const path of paths) {
      for (const [route, method] of [
        [path + "/download", "POST"],
        [path, "GET"],
      ]) {
        const response = await call(route, user, method);
        assert.equal(response.status, status, method + " after assignment revocation");
        assert.match(response.headers.get("cache-control"), /no-store/);
        assert.equal(response.headers.has("content-disposition"), false);
        assert.deepEqual(await response.json(), { error: "Report unavailable" });
      }
    }
  }
  // The Web session refreshes on a Gateway 401. The new authorization
  // version invalidates the page's previous cache partition.
  await denied(requester, 409);
  const reloaded = await loadSession(requester.cookie);
  assert.ok(reloaded.partition !== requester.partition);
  await denied(reloaded, 403);
  const fresh = await signIn();
  const access = await call("access", fresh);
  assert.equal(access.status, 200);
  assert.deepEqual((await access.json()).data, { read: false, export: false });
  await denied(fresh, 403);
  console.log(
    "PASS AT-13 completed exports and job details denied with old session and fresh sign-in",
  );
}
