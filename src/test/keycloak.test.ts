import assert from "node:assert";

import { Keycloak } from "./keycloak";
import { answers, Subject } from "./subject";

const TimeoutMs = 240_000;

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

  it("verify, except the refresh token", async () => {
    const tokens = await keycloak.signIn();

    const claims = await subject.verifier.verify(tokens.access_token);

    assert.strictEqual(claims.preferred_username, "ada");
    await assert.rejects(
      subject.verifier.verify(tokens.refresh_token),
      answers(403, "Forbidden (invalid algorithm)"),
    );
  });
});
