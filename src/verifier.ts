import { HTTPResult } from "@antelopejs/interface-api";
import type { JsonObject, VerifyOptions } from "@antelopejs/interface-auth";
import { decode, type Jwt, type JwtPayload, verify } from "jsonwebtoken";

import type { TrustedIssuer } from "./config";
import {
  AcceptedAlgorithms,
  type SigningKey,
  SigningKeys,
  type SigningKeysOptions,
} from "./signing-keys";

const UnauthorizedStatusCode = 401;
const ForbiddenStatusCode = 403;
const UnavailableStatusCode = 503;

interface Issuer {
  trusted: TrustedIssuer;
  keys: SigningKeys;
}

interface UnverifiedToken {
  algorithm: string;
  kid: string;
  issuer: string | undefined;
  claims: JsonObject;
}

function forbidden(reason: string): HTTPResult {
  return new HTTPResult(ForbiddenStatusCode, `Forbidden (${reason})`);
}

function decodeToken(token: string): Jwt | null {
  try {
    return decode(token, { complete: true });
  } catch {
    return null;
  }
}

function isKeyHeader(value: unknown): value is { kid: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "kid" in value &&
    typeof value.kid === "string"
  );
}

/**
 * The key ID in UTF-8, as RFC 7515 encodes it, or else as `decode` reads it: in
 * Latin-1, the encoding jsonwebtoken signs a header with.
 */
function readKeyId(token: string, decoded: string): string {
  if (!/[\u0080-\uffff]/.test(decoded)) {
    return decoded;
  }
  const encoded = token.slice(0, token.indexOf("."));
  const header: unknown = JSON.parse(
    Buffer.from(encoded, "base64url").toString(),
  );
  return isKeyHeader(header) && !header.kid.includes("\ufffd")
    ? header.kid
    : decoded;
}

function isClaimsSet(payload: Jwt["payload"] | null): payload is JwtPayload {
  return (
    typeof payload === "object" && payload !== null && !Array.isArray(payload)
  );
}

function readToken(token: string): UnverifiedToken {
  const decoded = decodeToken(token);
  if (!decoded) {
    throw forbidden("jwt malformed");
  }
  const { header, payload } = decoded;
  if (!AcceptedAlgorithms.has(header.alg)) {
    throw forbidden("invalid algorithm");
  }
  if (header.crit !== undefined) {
    throw forbidden("jwt has critical headers");
  }
  if (header.kid === undefined) {
    throw forbidden("jwt names no key");
  }
  if (!isClaimsSet(payload)) {
    throw forbidden("the payload is not a JSON object");
  }
  if (payload.exp === undefined) {
    throw forbidden("jwt has no expiration");
  }
  return {
    algorithm: header.alg,
    kid: readKeyId(token, header.kid),
    issuer: payload.iss,
    claims: payload,
  };
}

/**
 * What a token is for. An Amazon Cognito access token names its app client in
 * `client_id`, and has an `aud` only when it is bound to a resource server.
 */
function audiencesOf(claims: JsonObject): unknown[] {
  if (claims.aud !== undefined) {
    return [claims.aud].flat();
  }
  return claims.token_use === "access" ? [claims.client_id] : [];
}

function accepts(accepted: ReadonlySet<unknown>, values: unknown[]): boolean {
  return values.some((value) => accepted.has(value));
}

function checkRecipient(claims: JsonObject, trusted: TrustedIssuer): void {
  const { audiences, authorizedParties } = trusted;
  if (audiences.size === 0 && claims.aud !== undefined) {
    throw forbidden("jwt has an audience and the config accepts none");
  }
  if (audiences.size > 0 && !accepts(audiences, audiencesOf(claims))) {
    throw forbidden("jwt audience invalid");
  }
  if (
    authorizedParties.size > 0 &&
    !accepts(authorizedParties, [claims.azp ?? claims.client_id])
  ) {
    throw forbidden("jwt authorized party invalid");
  }
}

function checkSignatureAndTimes(
  token: string,
  { key, algorithms }: SigningKey,
  { ignoreExpiration, ignoreNotBefore, maxAge }: VerifyOptions,
): void {
  try {
    verify(token, key, {
      algorithms,
      ...(ignoreExpiration !== undefined && { ignoreExpiration }),
      ...(ignoreNotBefore !== undefined && { ignoreNotBefore }),
      ...(maxAge !== undefined && { maxAge: maxAge || `${maxAge}s` }),
    });
  } catch (error) {
    throw forbidden(error instanceof Error ? error.message : "jwt invalid");
  }
}

/** Verifies the tokens of the trusted issuers against the keys they publish. */
export class OidcVerifier {
  private readonly issuers: ReadonlyMap<string | undefined, Issuer>;

  constructor(trusted: readonly TrustedIssuer[], options: SigningKeysOptions) {
    this.issuers = new Map(
      trusted.map((entry) => [
        entry.issuer,
        { trusted: entry, keys: new SigningKeys(entry, options) },
      ]),
    );
  }

  /** Fetches the keys of every issuer. A provider that does not answer is a warning. */
  async fetchKeys(): Promise<void> {
    await Promise.all(
      [...this.issuers.values()].map(({ keys }) => keys.refresh()),
    );
  }

  /**
   * The claims of a token, once its signature, times, issuer, audience and
   * authorized party are checked.
   *
   * @throws {HTTPResult} 401 without a token, 403 for a token it refuses, 503
   * when the provider does not answer and the key of the token is not held
   */
  async verify(
    token: string | undefined,
    options: VerifyOptions = {},
  ): Promise<JsonObject> {
    if (!token) {
      throw new HTTPResult(UnauthorizedStatusCode, "Unauthorized");
    }
    const { algorithm, kid, issuer: name, claims } = readToken(token);
    const issuer = this.issuers.get(name);
    if (!issuer) {
      throw forbidden("jwt issuer invalid");
    }
    const published = await issuer.keys.find(kid);
    if (published === "unavailable") {
      throw new HTTPResult(
        UnavailableStatusCode,
        "Service Unavailable (the identity provider does not answer)",
      );
    }
    if (published === "unknown") {
      throw forbidden("jwt names an unknown key");
    }
    const key = published.get(algorithm);
    if (!key) {
      throw forbidden("invalid algorithm");
    }
    checkSignatureAndTimes(token, key, options);
    checkRecipient(claims, issuer.trusted);
    return claims;
  }
}
