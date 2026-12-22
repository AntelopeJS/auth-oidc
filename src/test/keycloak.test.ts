import assert from "node:assert";
import { decode } from "jsonwebtoken";

import { Keycloak } from "./keycloak";
import { answers, Subject } from "./subject";

const TimeoutMs = 240_000;

const keyIdOf = (token: string): string | undefined =>
  decode(token, { complete: true })?.header.kid;

describe("the tokens of a real Keycloak", function () {
  this.timeout(TimeoutMs);
  let keycloak: Keycloak;
  let subject: Subject;

  before(async function () {
    if (process.platform === "win32") {
      this.skip();
    }
    keycloak = await Keycloak.start();
    subject = new Subject({
      issuer: keycloak.issuer,
      audience: "my-api",
      authorizedParties: "web",
    });
  });
  after(async () => {
    await keycloak?.stop();
  });

  it("verify, except the refresh token and those for another audience", async () => {
    const tokens = await keycloak.signIn();
    const other = new Subject({ issuer: keycloak.issuer, audience: "other" });

    const claims = await subject.verifier.verify(tokens.access_token);

    assert.strictEqual(claims.preferred_username, "ada");
    await assert.rejects(
      subject.verifier.verify(tokens.refresh_token),
      answers(403, "Forbidden (invalid algorithm)"),
    );
    await assert.rejects(
      other.verifier.verify(tokens.access_token),
      answers(403, "Forbidden (jwt audience invalid)"),
    );
  });

  it("verify after a rotation, then with Keycloak stopped", async () => {
    const before = await keycloak.signIn();
    await subject.verifier.verify(before.access_token);
    await keycloak.rotateKey();
    const after = await keycloak.signIn();
    assert.notStrictEqual(
      keyIdOf(after.access_token),
      keyIdOf(before.access_token),
    );
    subject.passSeconds(10);

    await subject.verifier.verify(after.access_token);
    await subject.verifier.verify(before.access_token);

    await keycloak.stop();
    subject.passSeconds(600);
    await subject.verifier.verify(after.access_token);
    await subject.verifier.fetchKeys();
    await subject.verifier.verify(after.access_token);
    assert.strictEqual(subject.warnings.length, 1);
  });
});
