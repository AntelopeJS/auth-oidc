# auth-oidc

The AntelopeJS module that implements `@antelopejs/interface-auth` for OpenID Connect providers, published as `@antelopejs/auth-oidc`. It verifies tokens and never signs them.

## Layout

- `src/index.ts` holds the module lifecycle (`construct`, `destroy`, `start`, `stop`) and registers the implementation. `start` fetches the keys without waiting for them, so a provider that is down does not stop the project.
- `src/config.ts` checks the config and turns it into `TrustedIssuer`s.
- `src/verifier.ts` holds `OidcVerifier`: what a token must satisfy, and the claims that differ between providers.
- `src/signing-keys.ts` holds `SigningKeys`: discovery, the key set of one issuer, and when to fetch it again.
- `src/implementations/auth/index.ts` implements the interface-auth contract on top of `OidcVerifier`.
- `playground/` is a separate workspace package for manual runs with `pnpm dev`. The tests use its `keycloak-realm.json`.

## Rules

- The algorithm, the issuer and the key ID of a token are read before its signature is checked. Use them only to pick the key or to refuse the token.
- No token may make the module fetch more often than the cooldown of `SigningKeys` allows.

## Versioning

- Every `@antelopejs/*` range sits on the newest published minor and stops below the next one: `>=0.5.1 <0.6.0` on a 0.x package, `~1.23.0` on a 1.x one. A 0.x minor can break the contract, so moving to one means updating the code and raising both bounds together. The `dependency:ranges` step of `pnpm run checks` checks every range in the repository.
- When you raise a minimum, update the Compatibility table in `README.md` too.

## Tests

- `pnpm test` builds `dist`, then runs `scripts/test.mts`, which passes every `dist/test/*.test.js` to `ajs module test`. It leaves out the conformance suite of `@antelopejs/interface-auth`, because that suite signs its tokens through the module under test.
- `src/test/antelope.test.ts` (`antelopeJs.test` in `package.json`) describes the test project: this module with a fake provider, plus `@antelopejs/api` from npm at a pinned version on `127.0.0.1:5010`, so that port must be free. It must not import `src/verifier.ts`, even through a helper: that loads `@antelopejs/interface-api` before the modules share it.
- `src/test/keycloak.test.ts` starts Keycloak with Testcontainers, so it needs Docker. It is skipped on Windows, whose CI runners cannot run Linux containers.
- `antelope-lock/` records the lockfile `@antelopejs/api` installed with, and `ajs module test` installs from it, so every run tests the same dependencies. Commit what `pnpm test` records there. When you change the pinned version, refresh it with `rm -rf antelope-lock && pnpm run test`.
- `pnpm run checks` does not build or run the playground. Run it with `pnpm dev`.
- `pnpm benchmark` compares warm verifications with `@antelopejs/auth-jwt`. Update the table in `README.md` when you change the verification path.

<!-- antelopejs-guardrails:start -->
<!-- Managed by @antelopejs/tooling-configs. `antelopejs-sync` rewrites everything between these markers; write repository-specific guidance outside them. -->

## Guardrails

CI runs `pnpm run checks` in full on every pull request and reports what failed. The commit hook formats and lints the staged files. Locally, check only what you touched, one test file and not the suite, as the [`verify-changes`](.agents/skills/verify-changes/SKILL.md) skill says.

### Comments

Say it in code: a constraint in a type, a lint rule or a test, a public item's contract in TSDoc. Other comments are lint directives naming their rules, `@ts-expect-error <reason>`, `SAFETY: <reason>` above a type assertion, and license or tool directives. A reason states what the code does now.

### Tests

Each test names the wrong implementation it fails on, or is deleted. Drive behaviour through the public interface. An invariant over many files is a lint rule.

### Review

No tool checks these:

- A type guard checks the nested elements and values it claims.
- A no-upward import rule rejects same-tier peers; probe it with an import.
- A finding only an evasion or a patched internal can trigger goes under Attention and never blocks.

### Suppressions

`guardrails.suppressions.json` caps lint directives, `@ts-expect-error`, `SAFETY:` comments and rules a lint config turns off. Over a cap, fix the code or remove another suppression of that kind; only the operator raises a number. After removing suppressions, run `pnpm run suppressions:update` and commit the file.

### Budgets

`guardrails.budgets.json` holds performance budgets, every number a ceiling the tests read. Bring a measurement back under its budget; a pull request that raises one fails `checks` unless a commit message or the pull request body has a `Budget-Raise: <reason>` line.

<!-- antelopejs-guardrails:end -->
