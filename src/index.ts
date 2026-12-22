import { ImplementInterface } from "@antelopejs/interface-core";
import { Logging } from "@antelopejs/interface-core/logging";

import { type OidcConfig, readConfig } from "./config";
import { OidcVerifier } from "./verifier";

let verifier: OidcVerifier | undefined;

export async function construct(config: OidcConfig): Promise<void> {
  verifier = new OidcVerifier(readConfig(config), {
    warn: (message) => Logging.Warn(message),
    now: () => performance.now(),
  });
  void ImplementInterface(
    await import("@antelopejs/interface-auth"),
    await import("./implementations/auth"),
  );
}

export function getVerifier(): OidcVerifier {
  if (!verifier) {
    throw new Error("auth-oidc is not constructed");
  }

  return verifier;
}

export function destroy(): void {
  verifier = undefined;
}

export function start(): void {
  void getVerifier().fetchKeys();
}

export function stop(): void {}
