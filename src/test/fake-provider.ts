import assert from "node:assert";
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { JsonObject } from "@antelopejs/interface-auth";
import { type Algorithm, type JwtHeader, sign } from "jsonwebtoken";

export const Audience = "https://api.example.com";

/** A key pair of a provider, with the ID it publishes the public key under. */
export interface ProviderKey {
  kid: string;
  privateKey: KeyObject;
  algorithm: Algorithm;
}

export function rsaKey(
  kid: string,
  algorithm: Algorithm = "RS256",
): ProviderKey {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { kid, privateKey, algorithm };
}

export function ecKey(kid: string): ProviderKey {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { kid, privateKey, algorithm: "ES256" };
}

export function pemKey(kid: string, pem: string): ProviderKey {
  return { kid, privateKey: createPrivateKey(pem), algorithm: "RS256" };
}

export function publish(key: ProviderKey): JsonWebKey {
  return {
    ...createPublicKey(key.privateKey).export({ format: "jwk" }),
    kid: key.kid,
    alg: key.algorithm,
    use: "sig",
  };
}

function isAddressInfo(
  address: AddressInfo | string | null,
): address is AddressInfo {
  return typeof address === "object" && address !== null;
}

const nowInSeconds = (): number => Math.floor(Date.now() / 1000);

/** An OpenID Connect provider on a loopback port that counts what it serves. */
export class FakeProvider {
  published: JsonWebKey[];
  keyRequests = 0;
  discoveryRequests = 0;
  private server: Server | undefined;
  private port = 0;

  constructor(readonly key: ProviderKey) {
    this.published = [publish(key)];
  }

  get issuer(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Listens, on the port it had before when it was stopped. */
  async start(): Promise<void> {
    const server = createServer((request, response) => {
      if (request.url === "/keys") {
        this.keyRequests += 1;
        response.end(JSON.stringify({ keys: this.published }));
        return;
      }
      this.discoveryRequests += 1;
      response.end(
        JSON.stringify({
          issuer: this.issuer,
          jwks_uri: `${this.issuer}/keys`,
        }),
      );
    });
    this.server = server;
    await new Promise<void>((resolve) => {
      server.listen(this.port, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert.ok(isAddressInfo(address));
    this.port = address.port;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server) {
      return;
    }
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }

  /** A token of this provider, valid for {@link Audience} unless the claims say otherwise. */
  token(
    claims: JsonObject = {},
    header: Partial<JwtHeader> = {},
    key: ProviderKey = this.key,
  ): string {
    const defaults = {
      iss: this.issuer,
      aud: Audience,
      sub: "user-1",
      exp: nowInSeconds() + 3600,
    };
    return sign(JSON.stringify({ ...defaults, ...claims }), key.privateKey, {
      algorithm: key.algorithm,
      header: { alg: key.algorithm, kid: key.kid, ...header },
    });
  }
}

/** Runs the provider during the tests of the suite that calls this. */
export function serve(provider: FakeProvider): void {
  before(async () => {
    await provider.start();
  });
  after(async () => {
    await provider.stop();
  });
}
