# Playground

A local AntelopeJS project for trying `@antelopejs/auth-oidc` against a real Keycloak while you change it. `antelope.config.ts` loads three modules: `auth-oidc` from the parent folder, `@antelopejs/api` from npm with one HTTP server on port `5010`, and `playground` from this folder.

## Run it

Start Keycloak with the realm in `keycloak-realm.json`. It has the client `web`, the user `ada` and tokens for the audience `my-api`:

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v ./playground/keycloak-realm.json:/opt/keycloak/data/import/realm.json:ro \
  quay.io/keycloak/keycloak:26.8.4 start-dev --import-realm
```

Then run the project in watch mode, from the repository root:

```bash
pnpm dev
```

## Try it

Sign in, then call the protected route:

```bash
token=$(curl -s http://127.0.0.1:8080/realms/antelopejs/protocol/openid-connect/token \
  -d grant_type=password -d client_id=web -d username=ada -d password=playground | jq -r .access_token)
curl -i http://127.0.0.1:5010/me -H "Authorization: Bearer $token"
```

`GET /me` answers the claims of the token. It answers `401` without the header, and `403` once the token expired, five minutes later.

Set `OIDC_ISSUER` and `OIDC_AUDIENCE` to try the tokens of another provider.

## Compatibility

<!-- antelopejs-docs-compat:start -->

| Package                      | Supported | Tested with |
| ---------------------------- | --------- | ----------- |
| `@antelopejs/interface-api`  | `~0.4.0`  | `0.4.0`     |
| `@antelopejs/interface-auth` | `~0.3.0`  | `0.3.0`     |
| `@antelopejs/interface-core` | `~0.5.1`  | `0.5.5`     |

<!-- antelopejs-docs-compat:end -->
