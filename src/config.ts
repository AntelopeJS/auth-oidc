/** One OpenID Connect provider whose tokens the module accepts. */
export interface IssuerConfig {
  /**
   * The `iss` claim of the provider's tokens, character for character. Auth0
   * ends it with a slash, the other providers do not.
   */
  issuer: string;
  /**
   * The `aud` values accepted from this issuer. An Amazon Cognito access token
   * without `aud` is matched on its `client_id`.
   */
  audience?: string | string[];
  /**
   * The `azp` values accepted from this issuer: the origins of a Clerk
   * application, the client IDs elsewhere. A token without `azp` is matched on
   * its `client_id`.
   */
  authorizedParties?: string | string[];
  /**
   * Where the provider publishes its keys. Unset, the module reads it from the
   * discovery document of the issuer.
   */
  jwksUri?: string;
}

export interface OidcConfig {
  issuers: IssuerConfig[];
}

/** An issuer of the config, checked. At least one of the two sets has a value. */
export interface TrustedIssuer {
  issuer: string;
  audiences: ReadonlySet<string>;
  authorizedParties: ReadonlySet<string>;
  jwksUri: string | undefined;
}

function invalid(problem: string): Error {
  return new Error(`Invalid auth-oidc config: ${problem}`);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function readUrl(value: string, setting: string): string {
  if (!/^https?:\/\//.test(value) || !URL.canParse(value)) {
    throw invalid(`${setting} must be an http or https URL`);
  }
  return value;
}

function readValues(
  value: string | string[] | undefined,
  setting: string,
): ReadonlySet<string> {
  const values = value === undefined ? [] : [value].flat();
  if (!values.every(isNonEmptyString)) {
    throw invalid(`${setting} must hold non-empty strings`);
  }
  return new Set(values);
}

function readIssuer(config: IssuerConfig, index: number): TrustedIssuer {
  const setting = `issuers[${index}]`;
  const trusted: TrustedIssuer = {
    issuer: readUrl(config.issuer, `${setting}.issuer`),
    audiences: readValues(config.audience, `${setting}.audience`),
    authorizedParties: readValues(
      config.authorizedParties,
      `${setting}.authorizedParties`,
    ),
    jwksUri:
      config.jwksUri === undefined
        ? undefined
        : readUrl(config.jwksUri, `${setting}.jwksUri`),
  };
  if (trusted.audiences.size === 0 && trusted.authorizedParties.size === 0) {
    throw invalid(
      `${setting} needs an audience or authorizedParties, else a token that ${trusted.issuer} issued for any other application would be accepted`,
    );
  }
  return trusted;
}

/**
 * Checks the module config.
 *
 * @throws When no issuer is listed, an issuer is listed twice, a setting has
 * the wrong shape, or an issuer has neither an audience nor authorized parties
 */
export function readConfig(config: Partial<OidcConfig>): TrustedIssuer[] {
  if (!Array.isArray(config.issuers) || config.issuers.length === 0) {
    throw invalid("issuers must list at least one issuer");
  }
  const trusted = config.issuers.map(readIssuer);
  const names = trusted.map(({ issuer }) => issuer);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice !== undefined) {
    throw invalid(
      `${twice} is listed twice, list its audiences in one entry instead`,
    );
  }
  return trusted;
}
