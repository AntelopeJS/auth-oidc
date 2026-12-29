import assert from "node:assert";
import { createHmac, createPublicKey, sign as signBytes } from "node:crypto";
import type { JwtHeader } from "jsonwebtoken";

import {
  Audience,
  ecKey,
  FakeProvider,
  nowInSeconds,
  type ProviderKey,
  publish,
  rsaKey,
  serve,
} from "./fake-provider";
import { answers, Subject } from "./subject";

const encode = (value: JwtHeader): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

function resign(
  token: string,
  header: JwtHeader,
  sign: (input: string) => string,
): string {
  const input = `${encode(header)}.${token.split(".")[1]}`;
  return `${input}.${sign(input)}`;
}

const provider = new FakeProvider(rsaKey("current"));

function trusting(): Subject {
  return new Subject({ issuer: provider.issuer, audience: Audience });
}

describe("OidcVerifier.verify", () => {
  serve(provider);

  it("resolves the claims of a valid token", async () => {
    const claims = {
      sub: "user-7",
      roles: ["admin"],
      exp: nowInSeconds() + 60,
    };

    assert.deepStrictEqual(
      await trusting().verifier.verify(provider.token(claims)),
      { iss: provider.issuer, aud: Audience, ...claims },
    );
  });

  const otherKeys: ProviderKey[] = [ecKey("ec"), rsaKey("pss", "PS256")];
  for (const key of otherKeys) {
    it(`accepts a token signed with ${key.algorithm}`, async () => {
      provider.published.push(publish(key));

      const claims = await trusting().verifier.verify(
        provider.token({}, {}, key),
      );

      assert.strictEqual(claims.sub, "user-1");
    });
  }

  it("keeps the age limit when maxAge is 0, NaN or empty", async () => {
    const old = provider.token({ iat: nowInSeconds() - 60 });
    const unreadable = `"maxAge" should be a number of seconds or string representing a timespan eg: "1d", "20h", 60`;
    const limits: [string | number, string][] = [
      [0, "maxAge exceeded"],
      [Number.NaN, unreadable],
      ["", unreadable],
    ];

    for (const [maxAge, reason] of limits) {
      await assert.rejects(
        trusting().verifier.verify(old, { maxAge }),
        answers(403, `Forbidden (${reason})`),
      );
    }
  });

  it("answers 401 without a token", async () => {
    await assert.rejects(
      trusting().verifier.verify(undefined),
      answers(401, "Unauthorized"),
    );
  });

  it("honours the options of ValidateRaw", async () => {
    const expired = provider.token({
      exp: nowInSeconds() - 60,
      iat: nowInSeconds() - 120,
    });
    const early = provider.token({ nbf: nowInSeconds() + 60 });

    await trusting().verifier.verify(expired, { ignoreExpiration: true });
    await trusting().verifier.verify(early, { ignoreNotBefore: true });
    await assert.rejects(
      trusting().verifier.verify(expired, {
        ignoreExpiration: true,
        maxAge: "1m",
      }),
      answers(403, "Forbidden (maxAge exceeded)"),
    );
  });

  it("accepts each of two keys published under one key ID", async () => {
    const keys = [rsaKey("shared"), ecKey("shared")];
    provider.published.push(...keys.map(publish));
    const { verifier } = trusting();

    for (const key of keys) {
      const claims = await verifier.verify(provider.token({}, {}, key));
      assert.strictEqual(claims.sub, "user-1");
    }
  });

  it("reads the key ID of a header in UTF-8 or Latin-1", async () => {
    const key = rsaKey("cl\u00e9");
    provider.published.push(publish(key));
    const header = { alg: key.algorithm, kid: key.kid };
    const token = resign(provider.token(), header, (input) =>
      signBytes("sha256", Buffer.from(input), key.privateKey).toString(
        "base64url",
      ),
    );

    for (const signed of [token, provider.token({}, {}, key)]) {
      const claims = await trusting().verifier.verify(signed);
      assert.strictEqual(claims.sub, "user-1");
    }
  });

  it("checks a token against its own issuer when several are trusted", async () => {
    const other = new FakeProvider(rsaKey(provider.key.kid));
    await other.start();
    try {
      const both = new Subject(
        { issuer: provider.issuer, audience: Audience },
        { issuer: other.issuer, audience: "other" },
      );

      await both.verifier.verify(provider.token());
      await both.verifier.verify(other.token({ aud: "other" }));
      await assert.rejects(
        both.verifier.verify(other.token({ iss: provider.issuer })),
        answers(403, "Forbidden (invalid signature)"),
      );
      await assert.rejects(
        both.verifier.verify(provider.token({ aud: "other" })),
        answers(403, "Forbidden (jwt audience invalid)"),
      );
    } finally {
      await other.stop();
    }
  });
});

const refused: [string, string, () => string][] = [
  ["expired", "jwt expired", () => provider.token({ exp: nowInSeconds() - 1 })],
  [
    "not yet valid",
    "jwt not active",
    () => provider.token({ nbf: nowInSeconds() + 60 }),
  ],
  [
    "without expiration",
    "jwt has no expiration",
    () => provider.token({ exp: undefined }),
  ],
  [
    "unsigned",
    "invalid algorithm",
    () =>
      resign(
        provider.token(),
        { alg: "none", kid: provider.key.kid },
        () => "",
      ),
  ],
  [
    "signed with HS256 and the public key as the secret",
    "invalid algorithm",
    () =>
      resign(
        provider.token(),
        { alg: "HS256", kid: provider.key.kid },
        (input) =>
          createHmac(
            "sha256",
            createPublicKey(provider.key.privateKey).export({
              type: "spki",
              format: "pem",
            }),
          )
            .update(input)
            .digest("base64url"),
      ),
  ],
  [
    "signed with another algorithm than its key is published for",
    "invalid algorithm",
    () => provider.token({}, {}, { ...provider.key, algorithm: "PS256" }),
  ],
  [
    "from another issuer",
    "jwt issuer invalid",
    () => provider.token({ iss: "https://other.example.com" }),
  ],
  [
    "for another audience",
    "jwt audience invalid",
    () => provider.token({ aud: ["https://other.example.com"] }),
  ],
  [
    "without audience",
    "jwt audience invalid",
    () => provider.token({ aud: undefined, client_id: Audience }),
  ],
  [
    "with an unknown key ID",
    "jwt names an unknown key",
    () => provider.token({}, { kid: "unknown" }),
  ],
  [
    "without a key ID",
    "jwt names no key",
    () => provider.token({}, { kid: undefined }),
  ],
  [
    "signed by another key under a published key ID",
    "invalid signature",
    () => provider.token({}, {}, rsaKey(provider.key.kid)),
  ],
  [
    "with a critical header",
    "jwt has critical headers",
    () => provider.token({}, { crit: ["exp"] }),
  ],
  ["that is not a JWT", "jwt malformed", () => "not-a-token"],
];

describe("a token OidcVerifier.verify refuses", () => {
  serve(provider);

  for (const [name, reason, token] of refused) {
    it(`is one ${name}`, async () => {
      await assert.rejects(
        trusting().verifier.verify(token()),
        answers(403, `Forbidden (${reason})`),
      );
    });
  }
});
