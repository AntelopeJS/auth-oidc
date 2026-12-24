import assert from "node:assert";

import { type OidcConfig, readConfig } from "../config";

const issuer = "https://tenant.auth0.com/";
const audience = "https://api.example.com";

describe("the auth-oidc config", () => {
  const rejected: [string, Partial<OidcConfig>, string][] = [
    ["no issuers", {}, "issuers must list at least one issuer"],
    [
      "an empty list of issuers",
      { issuers: [] },
      "issuers must list at least one issuer",
    ],
    [
      "an issuer that is a bare domain",
      { issuers: [{ issuer: "tenant.auth0.com", audience }] },
      "issuers[0].issuer must be an http or https URL",
    ],
    [
      "a jwksUri that is a path",
      { issuers: [{ issuer, audience, jwksUri: "/keys" }] },
      "issuers[0].jwksUri must be an http or https URL",
    ],
    [
      "neither audience nor authorizedParties",
      { issuers: [{ issuer, audience }, { issuer: "https://b.example.com" }] },
      "issuers[1] needs an audience or authorizedParties, else a token that https://b.example.com issued for any other application would be accepted",
    ],
    [
      "an empty audience, as an unset variable gives",
      { issuers: [{ issuer, audience: "" }] },
      "issuers[0].audience must hold non-empty strings",
    ],
    [
      "an issuer listed twice",
      {
        issuers: [
          { issuer, audience },
          { issuer, audience: "other" },
        ],
      },
      `${issuer} is listed twice, list its audiences in one entry instead`,
    ],
  ];

  for (const [name, config, problem] of rejected) {
    it(`is refused with ${name}`, () => {
      assert.throws(() => readConfig(config), {
        message: `Invalid auth-oidc config: ${problem}`,
      });
    });
  }
});
