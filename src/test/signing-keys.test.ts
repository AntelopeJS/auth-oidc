import assert from "node:assert";
import { setTimeout } from "node:timers/promises";

import { Audience, FakeProvider, publish, rsaKey } from "./fake-provider";
import { answers, Subject } from "./subject";

const UnknownKey = answers(403, "Forbidden (jwt names an unknown key)");
const Unavailable = answers(
  503,
  "Service Unavailable (the identity provider does not answer)",
);

const next = rsaKey("next");
let provider: FakeProvider;
let subject: Subject;

function renewProvider(): void {
  beforeEach(async () => {
    provider = new FakeProvider(rsaKey("current"));
    await provider.start();
    subject = new Subject({ issuer: provider.issuer, audience: Audience });
  });
  afterEach(async () => {
    await provider.stop();
  });
}

describe("the signing keys of a provider", () => {
  renewProvider();

  it("are fetched once for concurrent first requests", async () => {
    const token = provider.token();

    await Promise.all(
      Array.from({ length: 50 }, () => subject.verifier.verify(token)),
    );

    assert.deepStrictEqual(
      [provider.discoveryRequests, provider.keyRequests],
      [1, 1],
    );
  });

  it("are fetched again when a token names a rotated key", async () => {
    await subject.verifier.verify(provider.token());
    provider.published = [publish(next)];
    subject.passSeconds(10);

    await subject.verifier.verify(provider.token({}, {}, next));

    assert.strictEqual(provider.keyRequests, 2);
  });

  it("are fetched once per ten seconds in a flood of unknown key IDs", async () => {
    await subject.verifier.verify(provider.token());
    const flood = async (): Promise<void> => {
      await Promise.all(
        Array.from({ length: 200 }, (_, index) =>
          assert.rejects(
            subject.verifier.verify(
              provider.token({}, { kid: `unknown-${index}` }),
            ),
            UnknownKey,
          ),
        ),
      );
    };

    await flood();
    assert.strictEqual(provider.keyRequests, 1);

    subject.passSeconds(10);
    await flood();
    await flood();
    assert.strictEqual(provider.keyRequests, 2);
  });

  it("pick up a rotation in the middle of a flood", async () => {
    const forged = provider.token({}, { kid: "unknown" });
    await assert.rejects(subject.verifier.verify(forged), UnknownKey);
    provider.published.push(publish(next));

    subject.passSeconds(10);
    await assert.rejects(subject.verifier.verify(forged), UnknownKey);

    await subject.verifier.verify(provider.token({}, {}, next));
    await subject.verifier.verify(provider.token());
  });

  it("drop a key the provider withdrew once they are ten minutes old", async () => {
    const token = provider.token();
    await subject.verifier.verify(token);
    provider.published = [publish(next)];

    subject.passSeconds(599);
    await subject.verifier.verify(token);
    assert.strictEqual(provider.keyRequests, 1);

    subject.passSeconds(1);
    await subject.verifier.verify(token);
    while (provider.keyRequests < 2) {
      await setTimeout(1);
    }
    await subject.verifier.fetchKeys();

    await assert.rejects(subject.verifier.verify(token), UnknownKey);
  });

  it("come from jwksUri without discovery", async () => {
    const issuer = "https://login.example.com";
    const behindProxy = new Subject({
      issuer,
      audience: Audience,
      jwksUri: `${provider.issuer}/keys`,
    });

    await behindProxy.verifier.verify(provider.token({ iss: issuer }));

    assert.strictEqual(provider.discoveryRequests, 0);
  });
});

describe("the signing keys of a provider that fails", () => {
  renewProvider();

  it("keep verifying while the provider is down", async () => {
    await subject.verifier.verify(provider.token());
    await provider.stop();

    for (let hour = 0; hour < 3; hour += 1) {
      subject.passSeconds(3600);
      await subject.verifier.verify(provider.token());
      await subject.verifier.fetchKeys();
    }

    assert.strictEqual(subject.warnings.length, 3);
    assert.match(
      subject.warnings[0] ?? "",
      /^auth-oidc could not fetch the signing keys of http:\S+, 1 held: fetch failed: .+$/,
    );
    await assert.rejects(
      subject.verifier.verify(provider.token({}, {}, next)),
      Unavailable,
    );
  });

  it("say why a provider on localhost cannot be reached", async () => {
    await provider.stop();
    const issuer = provider.issuer.replace("127.0.0.1", "localhost");
    const local = new Subject({ issuer, audience: Audience });

    await local.verifier.fetchKeys();

    assert.match(local.warnings[0] ?? "", /fetch failed: .*ECONNREFUSED/);
  });

  it("answer 503 until the provider answers for the first time", async () => {
    await provider.stop();
    await assert.rejects(
      subject.verifier.verify(provider.token()),
      Unavailable,
    );

    await provider.start();
    subject.passSeconds(10);

    await subject.verifier.verify(provider.token());
  });

  it("stay when the provider answers without a usable key", async () => {
    await subject.verifier.verify(provider.token());
    provider.published = [{ ...publish(next), use: "enc" }];
    subject.passSeconds(600);
    await subject.verifier.fetchKeys();

    await subject.verifier.verify(provider.token());

    assert.match(
      subject.warnings[0] ?? "",
      /publishes no RSA or ECDSA signing key/,
    );
  });

  it("are refused when the provider names itself otherwise, as Auth0 does with a slash", async () => {
    const issuer = `${provider.issuer}/`;
    const misspelt = new Subject({ issuer, audience: Audience });

    await assert.rejects(
      misspelt.verifier.verify(provider.token({ iss: issuer })),
      Unavailable,
    );

    assert.match(
      misspelt.warnings[0] ?? "",
      /names the issuer http:\/\/127\.0\.0\.1:\d+, so set issuer to exactly that$/,
    );
  });
});
