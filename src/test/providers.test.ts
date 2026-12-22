import assert from "node:assert";

import type { JsonObject } from "@antelopejs/interface-auth";

import type { IssuerConfig } from "../config";
import { FakeProvider, rsaKey, serve } from "./fake-provider";
import { answers, Subject } from "./subject";

const ClientId = "1example23456789";
const Origin = "https://app.example.com";
const Api = "https://api.example.com";

/** What a provider puts in its tokens, and the config that reads them. */
interface Case {
  name: string;
  config: Omit<IssuerConfig, "issuer">;
  claims: JsonObject;
  refusal?: string;
}

const cognitoAccess = {
  aud: undefined,
  client_id: ClientId,
  token_use: "access",
};
const cognitoId = { aud: ClientId, token_use: "id" };
const clerk = { aud: undefined, azp: Origin, sid: "sess_123" };
const auth0 = { aud: [Api, "https://tenant.auth0.com/userinfo"] };
const keycloak = { aud: "account", azp: "web", typ: "Bearer" };

const cases: Case[] = [
  {
    name: "a Cognito access token, on its client_id",
    config: { audience: ClientId },
    claims: cognitoAccess,
  },
  {
    name: "a Cognito ID token, on its aud",
    config: { audience: ClientId },
    claims: cognitoId,
  },
  {
    name: "a Cognito access token of another app client",
    config: { audience: ClientId },
    claims: { ...cognitoAccess, client_id: "other" },
    refusal: "jwt audience invalid",
  },
  {
    name: "a Cognito access token bound to another resource server",
    config: { audience: ClientId },
    claims: { ...cognitoAccess, aud: "https://other.example.com" },
    refusal: "jwt audience invalid",
  },
  {
    name: "a Cognito access token when only authorizedParties is set",
    config: { authorizedParties: ClientId },
    claims: cognitoAccess,
  },
  {
    name: "a Cognito ID token when only authorizedParties is set",
    config: { authorizedParties: ClientId },
    claims: cognitoId,
    refusal: "jwt has an audience and the config accepts none",
  },
  {
    name: "a Clerk session token, on its azp",
    config: { authorizedParties: ["http://localhost:3000", Origin] },
    claims: clerk,
  },
  {
    name: "a Clerk session token of another origin",
    config: { authorizedParties: Origin },
    claims: { ...clerk, azp: "https://evil.example.com" },
    refusal: "jwt authorized party invalid",
  },
  {
    name: "a Clerk session token without azp",
    config: { authorizedParties: Origin },
    claims: { ...clerk, azp: undefined },
    refusal: "jwt authorized party invalid",
  },
  {
    name: "an Auth0 access token, on one of its audiences",
    config: { audience: Api, authorizedParties: "web" },
    claims: { ...auth0, azp: "web" },
  },
  {
    name: "an Auth0 access token of the RFC 9068 profile, on its client_id",
    config: { audience: Api, authorizedParties: "web" },
    claims: { ...auth0, client_id: "web" },
  },
  {
    name: "an Auth0 access token of another application",
    config: { audience: Api, authorizedParties: "web" },
    claims: { ...auth0, azp: "other" },
    refusal: "jwt authorized party invalid",
  },
  {
    name: "a Keycloak access token without an audience mapper",
    config: { audience: Api },
    claims: keycloak,
    refusal: "jwt audience invalid",
  },
];

describe("the tokens of each provider", () => {
  const provider = new FakeProvider(rsaKey("current"));

  serve(provider);

  for (const { name, config, claims, refusal } of cases) {
    it(`${refusal === undefined ? "accepts" : "refuses"} ${name}`, async () => {
      const { verifier } = new Subject({ issuer: provider.issuer, ...config });
      const verified = verifier.verify(provider.token(claims));

      if (refusal === undefined) {
        assert.strictEqual((await verified).sub, "user-1");
      } else {
        await assert.rejects(verified, answers(403, `Forbidden (${refusal})`));
      }
    });
  }
});
