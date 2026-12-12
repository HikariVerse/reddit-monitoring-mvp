import assert from "node:assert/strict";
import test from "node:test";
import { collectionDiagnostic } from "../../src/modules/collection/diagnostics";

test("collection diagnostics keep actionable status and hide request credentials on read and write", () => {
  for (const detail of [
    "Authorization: Bearer synthetic-value", "X-API-Key: synthetic-value", "token=synthetic-value",
    "https://provider.test/search?api_key=synthetic-value", '{"access_token":"synthetic-value"}',
    "Cookie: session=synthetic-value", "signature=synthetic-value",
  ]) {
    const message = collectionDiagnostic("Provider returned HTTP 502 " + detail);
    assert.equal(message, "Provider returned HTTP 502");
    assert.equal(collectionDiagnostic(message), message);
  }
  assert.equal(collectionDiagnostic("Invalid API key: synthetic-value"), "Invalid credential");
  assert.equal(collectionDiagnostic("Waiting for provider budget"), "Waiting for provider budget");
  assert.equal(collectionDiagnostic("Invalid feed URL"), "Invalid feed URL");
  assert.equal(collectionDiagnostic(null), null);
});
