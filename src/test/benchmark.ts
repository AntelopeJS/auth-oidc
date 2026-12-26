import assert from "node:assert";
import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as authJwt from "@antelopejs/auth-jwt";
import { ImplementInterface } from "@antelopejs/interface-core";
import * as runtime from "@antelopejs/interface-core/runtime";
import type { AuthClaims } from "@antelopejs/interface-auth";

import { Audience, FakeProvider, rsaKey } from "./fake-provider";
import { Subject } from "./subject";

const Rounds = 9;
const RoundMs = 1000;

interface Contender {
  name: string;
  verify: (token: string) => Promise<AuthClaims> | boolean;
  rates: number[];
}

async function verificationsPerSecond(
  contender: Contender,
  token: string,
): Promise<number> {
  const start = performance.now();
  let count = 0;
  while (performance.now() - start < RoundMs) {
    for (let batch = 0; batch < 100; batch += 1) {
      assert.ok(await contender.verify(token));
    }
    count += 100;
  }
  return (count * 1000) / (performance.now() - start);
}

async function main(): Promise<void> {
  void ImplementInterface(runtime, {
    GetRuntimeInfo: async () => ({
      dev: false,
      projectPath: process.cwd(),
      env: "production",
    }),
    RegisterDevServer: async () => {},
  });
  const key = rsaKey("benchmark");
  const provider = new FakeProvider(key);
  const folder = mkdtempSync(join(tmpdir(), "auth-oidc-benchmark-"));
  await provider.start();
  try {
    const token = provider.token({ iat: Math.floor(Date.now() / 1000) });
    const signKey = join(folder, "private.pem");
    writeFileSync(
      signKey,
      key.privateKey.export({ type: "pkcs8", format: "pem" }),
    );
    await authJwt.construct({
      signKey,
      verifyKey: signKey,
      verifyOptions: {
        algorithms: ["RS256"],
        issuer: provider.issuer,
        audience: Audience,
      },
    });
    const jwt = authJwt.getJWTHandler();
    const { verifier } = new Subject({
      issuer: provider.issuer,
      audience: Audience,
    });
    await verifier.fetchKeys();

    const signedPart = Buffer.from(token.slice(0, token.lastIndexOf(".")));
    const publicKey = createPublicKey(key.privateKey);
    const signature = Buffer.from(token.split(".")[2] ?? "", "base64url");
    const contenders: Contender[] = [
      {
        name: "auth-oidc, warm keys",
        verify: async (value) => await verifier.verify(value),
        rates: [],
      },
      {
        name: "auth-jwt, RS256",
        verify: async (value) => await jwt.verify(value),
        rates: [],
      },
      {
        name: "RSA signature alone",
        verify: () => verify("sha256", signedPart, publicKey, signature),
        rates: [],
      },
    ];

    const tampered = `${token.slice(0, -8)}AAAAAAAA`;
    await assert.rejects(verifier.verify(tampered));
    await assert.rejects(jwt.verify(tampered));

    for (const contender of contenders) {
      await verificationsPerSecond(contender, token);
    }
    for (let round = 0; round < Rounds; round += 1) {
      for (const contender of contenders) {
        contender.rates.push(await verificationsPerSecond(contender, token));
      }
    }

    console.log(
      `Node ${process.version}, ${Rounds} alternating rounds of ${RoundMs} ms, one core, ${provider.keyRequests} fetch of the keys`,
    );
    for (const { name, rates } of contenders) {
      const sorted = rates.sort((a, b) => a - b).map(Math.round);
      const median = sorted[(Rounds - 1) / 2];
      console.log(
        `${name}: ${median} verifications/s (${sorted[0]} to ${sorted.at(-1)})`,
      );
    }
  } finally {
    await provider.stop();
    rmSync(folder, { recursive: true });
  }
}

void main();
