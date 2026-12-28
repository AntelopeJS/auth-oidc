import { createPublicKey, type KeyObject } from "node:crypto";
import type { Algorithm } from "jsonwebtoken";

import type { TrustedIssuer } from "./config";

const MaxAgeMs = 600_000;
const CooldownMs = 10_000;
const FetchTimeoutMs = 5_000;

const AlgorithmsByKeyType = new Map<string | undefined, Algorithm[]>([
  ["rsa", ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512"]],
  ["ec", ["ES256", "ES384", "ES512"]],
]);

export const AcceptedAlgorithms: ReadonlySet<string> = new Set(
  [...AlgorithmsByKeyType.values()].flat(),
);

export interface SigningKey {
  key: KeyObject;
  algorithms: Algorithm[];
}

/** The keys published under one key ID, one for each algorithm they verify. */
type KeysByAlgorithm = ReadonlyMap<string, SigningKey>;

type KeyLookup = KeysByAlgorithm | "unknown" | "unavailable";

const JwkMembers = ["kty", "use", "alg", "crv", "n", "e", "x", "y"] as const;

type PublishedKey = { kid: string } & Partial<
  Record<(typeof JwkMembers)[number], string>
>;

interface KeySet {
  keys: unknown[];
}

interface Discovery {
  issuer: string;
  jwks_uri: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isPublishedKey(value: unknown): value is PublishedKey {
  return (
    isRecord(value) &&
    isString(value.kid) &&
    JwkMembers.every(
      (member) => value[member] === undefined || isString(value[member]),
    )
  );
}

function isKeySet(value: unknown): value is KeySet {
  return isRecord(value) && Array.isArray(value.keys);
}

function isDiscovery(value: unknown): value is Discovery {
  return isRecord(value) && isString(value.issuer) && isString(value.jwks_uri);
}

function parseKey(jwk: PublishedKey): KeyObject | undefined {
  try {
    return createPublicKey({ key: jwk, format: "jwk" });
  } catch {
    return undefined;
  }
}

function readSigningKey(jwk: PublishedKey): SigningKey | undefined {
  const key = parseKey(jwk);
  if (!key || (jwk.use !== undefined && jwk.use !== "sig")) {
    return undefined;
  }
  const algorithms = (
    AlgorithmsByKeyType.get(key.asymmetricKeyType) ?? []
  ).filter((algorithm) => jwk.alg === undefined || jwk.alg === algorithm);
  return algorithms.length > 0 ? { key, algorithms } : undefined;
}

async function fetchDocument<T>(
  url: string,
  signal: AbortSignal,
  isExpected: (value: unknown) => value is T,
): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${url} answered ${response.status}`);
  }
  const body: unknown = await response.json();
  if (!isExpected(body)) {
    throw new Error(`${url} did not answer the expected document`);
  }
  return body;
}

async function discoverJwksUri(
  issuer: string,
  signal: AbortSignal,
): Promise<string> {
  const url = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
  const discovery = await fetchDocument(url, signal, isDiscovery);
  if (discovery.issuer !== issuer) {
    throw new Error(
      `${url} names the issuer ${discovery.issuer}, so set issuer to exactly that`,
    );
  }
  return discovery.jwks_uri;
}

async function fetchKeys(
  trusted: TrustedIssuer,
): Promise<Map<string, KeysByAlgorithm>> {
  const signal = AbortSignal.timeout(FetchTimeoutMs);
  const url =
    trusted.jwksUri ?? (await discoverJwksUri(trusted.issuer, signal));
  const { keys } = await fetchDocument(url, signal, isKeySet);
  const signingKeys = new Map<string, Map<string, SigningKey>>();
  for (const jwk of keys.filter(isPublishedKey)) {
    const signingKey = readSigningKey(jwk);
    if (!signingKey) {
      continue;
    }
    const { key, algorithms } = signingKey;
    const byAlgorithm =
      signingKeys.get(jwk.kid) ?? new Map<string, SigningKey>();
    for (const algorithm of algorithms) {
      byAlgorithm.set(algorithm, { key, algorithms: [algorithm] });
    }
    signingKeys.set(jwk.kid, byAlgorithm);
  }
  if (signingKeys.size === 0) {
    throw new Error(`${url} publishes no RSA or ECDSA signing key`);
  }
  return signingKeys;
}

function describe(cause: unknown): string {
  if (!(cause instanceof Error)) {
    return String(cause);
  }
  const message =
    cause instanceof AggregateError
      ? cause.errors.map(describe).join(", ")
      : cause.message;
  return cause.cause === undefined
    ? message
    : `${message}: ${describe(cause.cause)}`;
}

export interface SigningKeysOptions {
  /** Receives what stopped a fetch of the keys. */
  warn: (message: string) => void;
  /** Milliseconds on a clock that never goes back. */
  now: () => number;
}

/**
 * The signing keys of one issuer. It fetches them again when a lookup finds
 * them ten minutes old, without making that lookup wait, and when a token names
 * a key it does not hold, at most once per ten seconds. It keeps the keys it has
 * while the provider does not answer.
 */
export class SigningKeys {
  private keys: ReadonlyMap<string, KeysByAlgorithm> = new Map();
  private fetchedAt = Number.NEGATIVE_INFINITY;
  private attemptedAt = Number.NEGATIVE_INFINITY;
  private failing = false;
  private pending: Promise<void> | undefined;

  constructor(
    private readonly trusted: TrustedIssuer,
    private readonly options: SigningKeysOptions,
  ) {}

  async find(kid: string): Promise<KeyLookup> {
    const held = this.keys.get(kid);
    if (held) {
      if (this.options.now() - this.fetchedAt >= MaxAgeMs) {
        void this.refresh();
      }
      return held;
    }
    await this.refresh();
    return this.keys.get(kid) ?? (this.failing ? "unavailable" : "unknown");
  }

  /** Fetches the keys, unless a fetch runs or one started less than the cooldown ago. */
  refresh(): Promise<void> {
    const now = this.options.now();
    if (!this.pending && now - this.attemptedAt >= CooldownMs) {
      this.attemptedAt = now;
      this.pending = this.load().finally(() => {
        this.pending = undefined;
      });
    }
    return this.pending ?? Promise.resolve();
  }

  private async load(): Promise<void> {
    try {
      this.keys = await fetchKeys(this.trusted);
      this.fetchedAt = this.options.now();
      this.failing = false;
    } catch (error) {
      this.failing = true;
      this.options.warn(
        `auth-oidc could not fetch the signing keys of ${this.trusted.issuer}, ${this.keys.size} held: ${describe(error)}`,
      );
    }
  }
}
