import type { AuthClaims, VerifyOptions } from "@antelopejs/interface-auth";

import { getVerifier } from "../../index";

const SignRefusal =
  "@antelopejs/auth-oidc does not sign tokens: only the OpenID Connect provider holds the private key. To issue your own tokens, use @antelopejs/auth-jwt.";

export namespace internal {
  export function Verify(
    data?: string,
    options?: VerifyOptions,
  ): Promise<AuthClaims> {
    return getVerifier().verify(data, options);
  }

  export function Sign(): Promise<string> {
    return Promise.reject(new Error(SignRefusal));
  }
}
