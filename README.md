<a href="https://github.com/AntelopeJS/antelopejs"><img data-illustration src="./.github/readme/strip.svg" width="100%" alt="PROVIDER · AUTH OIDC: part of AntelopeJS, hexagonal architecture beyond your own code. A glowing button reads Star AntelopeJS."></a>

<div align="center">

# `@antelopejs/auth-oidc`

<a href="https://www.npmjs.com/package/@antelopejs/auth-oidc"><img data-illustration alt="npm" src="https://img.shields.io/npm/v/@antelopejs/auth-oidc?style=for-the-badge&labelColor=000000&color=000000"></a> <a href="./LICENSE"><img data-illustration alt="License" src="https://img.shields.io/npm/l/@antelopejs/auth-oidc?style=for-the-badge&labelColor=000000&color=000000"></a> <a href="https://discord.gg/g4pFt6eXqu"><img data-illustration alt="Discord" src="https://img.shields.io/badge/Discord-18181B?logo=discord&style=for-the-badge&color=000000"></a> <a href="https://interfaces.antelopejs.com/docs/auth/introduction"><img data-illustration alt="Documentation" src="https://img.shields.io/badge/Docs-18181B?style=for-the-badge&color=000000"></a> <a href="https://github.com/AntelopeJS/antelopejs"><img data-illustration alt="Star AntelopeJS" src="https://img.shields.io/github/stars/AntelopeJS/antelopejs?label=Star%20AntelopeJS&style=for-the-badge&labelColor=000000&color=000000&logo=github"></a>

**The OpenID Connect provider of the AntelopeJS auth interface. It verifies the tokens of Auth0, Clerk, Keycloak or Amazon Cognito against the keys they publish.**

[Documentation](https://interfaces.antelopejs.com/docs/auth/introduction) · [Providers](#providers) · [All interfaces and providers](https://github.com/AntelopeJS/antelopejs#ecosystem)

</div>

This module implements [`@antelopejs/interface-auth`](https://github.com/AntelopeJS/interface-auth) for applications whose users sign in with an OpenID Connect provider. It checks each token on your server, with public keys it fetches from the provider and keeps in memory.

It only verifies tokens. `SignRaw` and `SignServerResponse` throw, because the private key stays with the provider. To issue your own tokens, use [`@antelopejs/auth-jwt`](https://github.com/AntelopeJS/auth-jwt).

## Install

```bash
ajs project modules add @antelopejs/auth-oidc
ajs project modules install
```

`ajs project modules install` adds `@antelopejs/api` when no module of the project implements the API interface yet.

## Configuration

List each issuer you trust, with the audience its tokens must be for:

```typescript [antelope.config.ts]
import { defineConfig } from "@antelopejs/interface-core/config";

export default defineConfig({
  name: "my-project",
  modules: {
    "auth-oidc": {
      source: {
        type: "package",
        package: "@antelopejs/auth-oidc",
        version: "~0.1.0",
      },
      config: {
        issuers: [
          {
            issuer: "https://my-tenant.eu.auth0.com/",
            audience: "https://api.example.com",
          },
        ],
      },
    },
  },
});
```

To set a value from the environment, read `process.env` in this file. `envOverrides` cannot reach into a list.

| Key                 | Description                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `issuer`            | The `iss` claim of the tokens, character for character. Use `https`: whoever can change the answer of an `http` address can forge tokens.                                 |
| `audience`          | One or several accepted `aud` values. A token needs one of them.                                                                                                          |
| `authorizedParties` | One or several accepted `azp` values, the application that asked for the token. A token without `azp` is matched on its `client_id`.                                      |
| `jwksUri`           | Where to fetch the keys. Unset, the module reads it from `<issuer>/.well-known/openid-configuration`. Set it when your server reaches the provider under another address. |

Each issuer needs `audience`, `authorizedParties` or both. With both, a token must match both. With `authorizedParties` alone, a token that carries an `aud` is refused, because nothing says it is for you.

## Quick start

In the module that serves the routes, add both interfaces:

```bash
pnpm add @antelopejs/interface-api @antelopejs/interface-auth
```

Clients of an OpenID Connect provider send `Authorization: Bearer <token>`. The default `@Authentication()` decorator reads the `x-antelopejs-auth` header or the `ANTELOPEJS_AUTH` cookie instead, so create a decorator that reads the bearer token:

```typescript [src/index.ts]
import { Controller, Get } from "@antelopejs/interface-api";
import {
  type AuthSource,
  CreateAuthDecorator,
  type JsonObject,
} from "@antelopejs/interface-auth";

const bearer: AuthSource = (request) =>
  request.headers.authorization?.replace(/^Bearer /i, "");

const User = CreateAuthDecorator({ source: bearer });

export class ProfileController extends Controller("/profile") {
  @Get("/me")
  me(@User() claims: JsonObject) {
    return { id: claims.sub };
  }
}
```

| Status | When                                                                                                           |
| ------ | -------------------------------------------------------------------------------------------------------------- |
| `401`  | The request has no token.                                                                                      |
| `403`  | The token is refused. The body names the reason, such as `Forbidden (jwt expired)`.                            |
| `503`  | The provider does not answer, and the module does not hold the key of the token. The log says what went wrong. |

## Providers

### Auth0

```typescript fragment
issuers: [
  {
    issuer: "https://my-tenant.eu.auth0.com/",
    audience: "https://api.example.com",
  },
],
```

- `issuer` ends with a slash. With a custom domain, it is that domain, with the slash too.
- `audience` is the identifier of your API in the Auth0 dashboard. The frontend must ask for that audience when it signs in. Otherwise Auth0 returns an opaque access token, which no one can verify offline.
- Keep the signing algorithm of the API on `RS256`. The module refuses `HS256`.
- To accept some applications only, list their client IDs in `authorizedParties`. Both token profiles work: the Auth0 profile names the application in `azp`, the RFC 9068 profile in `client_id`.

### Clerk

```typescript fragment
issuers: [
  {
    issuer: "https://clerk.example.com",
    authorizedParties: ["https://app.example.com", "http://localhost:3000"],
  },
],
```

- `issuer` is the Frontend API URL of the instance, `https://<name>.clerk.accounts.dev` in development.
- Session tokens carry no `aud`. Their `azp` is the origin of the page that asked for the token, so list the origins of your frontends.
- Clerk leaves `azp` out when the request had no `Origin`, as in a native application. The module refuses such a token when `authorizedParties` is set. For these clients, create a JWT template with an `aud` claim and set `audience` instead.
- A user who still has to choose an organization gets a valid token with `sts: "pending"`. Refuse it in a validator if your application requires an organization:

```typescript
import { HTTPResult } from "@antelopejs/interface-api";
import {
  type AuthSource,
  CreateAuthDecorator,
} from "@antelopejs/interface-auth";

const bearer: AuthSource = (request) =>
  request.headers.authorization?.replace(/^Bearer /i, "");

export const ActiveUser = CreateAuthDecorator({
  source: bearer,
  validator: (claims) => {
    if (typeof claims === "string" || claims.sts === "pending") {
      throw new HTTPResult(403, "Forbidden (the session is not active)");
    }
    return claims;
  },
});
```

### Keycloak

```typescript fragment
issuers: [
  {
    issuer: "https://login.example.com/realms/my-realm",
    audience: "my-api",
  },
],
```

- By default, `aud` does not name your API. In the client that signs users in, open the dedicated client scope, add a mapper of type Audience, and put `my-api` in Included Custom Audience.
- To accept some clients only, list their client IDs in `authorizedParties`.
- When your server reaches Keycloak under an internal address, keep the public address in `issuer` and set `jwksUri` to `http://keycloak:8080/realms/my-realm/protocol/openid-connect/certs`.
- Keep the realm on an RSA or ECDSA signature algorithm. The module does not verify `EdDSA`.

### Cognito

```typescript fragment
issuers: [
  {
    issuer: "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_EXAMPLE",
    audience: "1example23456789",
  },
],
```

- `audience` is the ID of the app client. An ID token carries it in `aud`. An access token carries it in `client_id` and has no `aud`, so the module compares `client_id` when `token_use` is `access`.
- To accept access tokens and refuse ID tokens, set `authorizedParties` to the ID of the app client instead of `audience`.
- An access token bound to a resource server does have an `aud`, the URL of that server. Put the URL in `audience`.

## What it checks

- The algorithm is `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `PS512`, `ES256`, `ES384` or `ES512`. Unsigned tokens and every `HS` algorithm are refused. A key published with an `alg` only verifies that algorithm.
- The signature matches the key the token names in `kid`. A token without `kid` is refused.
- `exp` is present and not past, and `nbf` is not ahead. `ValidateRaw` accepts `ignoreExpiration`, `ignoreNotBefore` and `maxAge`.
- `iss` is an issuer of the config, and `aud` and `azp` match what the config accepts for it.

It does not ask the provider about each token, so a token revoked before it expires still passes. Keep the lifetime of access tokens short.

## How it keeps the keys

The module fetches the keys of every issuer when the project starts. No timer refreshes them: the first request that uses keys ten minutes old or older starts a new fetch. That request does not wait, so the old keys check it, even if the provider withdrew one of them since.

A token that names a key the module does not hold triggers a fetch, so a rotated key works at once. These fetches start at most once per ten seconds and issuer, however many unknown keys the tokens name. A key that appears within ten seconds of the last fetch waits for the next one.

While the provider does not answer, the module keeps verifying with the keys it holds, for as long as the outage lasts, and logs a warning for each failed fetch. A key withdrawn during the outage stays accepted until the provider answers again.

## Performance

With warm keys, a verification costs about the same as in `auth-jwt`, and more than half of it is the RSA signature check:

| RS256, one core     | Verifications per second |
| ------------------- | ------------------------ |
| `auth-oidc`         | 21,900                   |
| `auth-jwt`          | 22,400                   |
| RSA signature alone | 36,500                   |

These are medians of nine alternating one-second rounds on a 2.6 GHz Intel Xeon. Run `pnpm benchmark` to measure your machine.

## Compatibility

<!-- antelopejs-docs-compat:start -->

| Package                      | Supported | Tested with |
| ---------------------------- | --------- | ----------- |
| `@antelopejs/interface-api`  | `~0.4.0`  | `0.4.1`     |
| `@antelopejs/interface-auth` | `~0.3.0`  | `0.3.0`     |
| `@antelopejs/interface-core` | `~0.5.1`  | `0.5.6`     |

<!-- antelopejs-docs-compat:end -->

The generated table lists the interface packages and ranges this module loads, read from `package.json`.

## Contributing

```bash
pnpm install
pnpm dev            # run the playground/ project in watch mode
pnpm lint
pnpm format:check
pnpm knip
pnpm test           # build, then ajs module test
```

`pnpm test` starts Keycloak with Testcontainers, so it needs a Docker daemon. Set `KEYCLOAK_TEST_IMAGE` to test another version.

Read the [contribution guidelines](CONTRIBUTING.md) before opening a pull request.

## Part of AntelopeJS

This package belongs to [AntelopeJS](https://github.com/AntelopeJS/antelopejs), the TypeScript framework where modules depend on contracts and the application chooses the provider. The open-source back office [AntelopeJS DMS](https://github.com/AntelopeJS/dms) is built on it.

<!-- antelopejs-framework-modules:start -->

| Area         | Contracts                                                                                                                                                                                                                                                                                                                                                                                                                  | Providers                                                                                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API          | [`interface-api`](https://github.com/AntelopeJS/interface-api) · [`interface-api-util`](https://github.com/AntelopeJS/interface-api-util) · [`interface-data-api`](https://github.com/AntelopeJS/interface-data-api)                                                                                                                                                                                                       | [`api`](https://github.com/AntelopeJS/api)                                                                                                                                                                                                          |
| Auth         | [`interface-auth`](https://github.com/AntelopeJS/interface-auth)                                                                                                                                                                                                                                                                                                                                                           | [`auth-jwt`](https://github.com/AntelopeJS/auth-jwt)                                                                                                                                                                                                |
| Database     | [`interface-database`](https://github.com/AntelopeJS/interface-database) · [`interface-database-decorators`](https://github.com/AntelopeJS/interface-database-decorators) · [`interface-database-catalog`](https://github.com/AntelopeJS/interface-database-catalog) · [`interface-mongodb`](https://github.com/AntelopeJS/interface-mongodb) · [`interface-rethinkdb`](https://github.com/AntelopeJS/interface-rethinkdb) | [`postgres`](https://github.com/AntelopeJS/postgres) · [`mysql`](https://github.com/AntelopeJS/mysql) · [`mongodb`](https://github.com/AntelopeJS/mongodb) · [`rethinkdb`](https://github.com/AntelopeJS/rethinkdb)                                 |
| Redis        | [`interface-redis`](https://github.com/AntelopeJS/interface-redis) · [`interface-redis-scheduler`](https://github.com/AntelopeJS/interface-redis-scheduler)                                                                                                                                                                                                                                                                | [`redis`](https://github.com/AntelopeJS/redis)                                                                                                                                                                                                      |
| Email        | [`interface-email`](https://github.com/AntelopeJS/interface-email)                                                                                                                                                                                                                                                                                                                                                         | [`nodemailer`](https://github.com/AntelopeJS/nodemailer) · [`brevo`](https://github.com/AntelopeJS/brevo)                                                                                                                                           |
| File storage | [`interface-file-storage`](https://github.com/AntelopeJS/interface-file-storage)                                                                                                                                                                                                                                                                                                                                           | [`file-storage-local`](https://github.com/AntelopeJS/file-storage-local) · [`file-storage-s3`](https://github.com/AntelopeJS/file-storage-s3)                                                                                                       |
| Payments     | [`interface-payment`](https://github.com/AntelopeJS/interface-payment) · [`interface-subscriptions`](https://github.com/AntelopeJS/interface-subscriptions) · [`interface-stripe`](https://github.com/AntelopeJS/interface-stripe)                                                                                                                                                                                         | [`stripe`](https://github.com/AntelopeJS/stripe) · [`mollie`](https://github.com/AntelopeJS/mollie) · [`checkout-com`](https://github.com/AntelopeJS/checkout-com) · [`payment-subscriptions`](https://github.com/AntelopeJS/payment-subscriptions) |

<!-- antelopejs-framework-modules:end -->

## License

[Apache-2.0](LICENSE)
