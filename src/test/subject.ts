import assert from "node:assert";
import type { HTTPResult } from "@antelopejs/interface-api";

import { type IssuerConfig, readConfig } from "../config";
import { OidcVerifier } from "../verifier";

/** A verifier on a clock the test moves, with the warnings it gave. */
export class Subject {
  readonly warnings: string[] = [];
  readonly verifier: OidcVerifier;
  private elapsed = 0;

  constructor(...issuers: IssuerConfig[]) {
    this.verifier = new OidcVerifier(readConfig({ issuers }), {
      warn: (message) => this.warnings.push(message),
      now: () => this.elapsed,
    });
  }

  passSeconds(seconds: number): void {
    this.elapsed += seconds * 1000;
  }
}

/** Matches the status and body of a refusal. */
export function answers(
  status: number,
  body: string,
): (error: HTTPResult) => boolean {
  return (error) => {
    assert.deepStrictEqual(
      [error.getStatus(), error.getBody()],
      [status, body],
    );
    return true;
  };
}
