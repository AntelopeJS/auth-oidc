import assert from "node:assert";
import { Controller, Get } from "@antelopejs/interface-api";
import {
  type AuthSource,
  CreateAuthDecorator,
  type JsonObject,
  SignRaw,
} from "@antelopejs/interface-auth";

const Url = "http://127.0.0.1:5010/oidc-test/me";

const bearer: AuthSource = (request) =>
  request.headers.authorization?.replace(/^Bearer /i, "");
const User = CreateAuthDecorator({ source: bearer });

class ProfileController extends Controller("/oidc-test") {
  @Get("me")
  me(@User() claims: JsonObject): JsonObject {
    return { sub: claims.sub };
  }
}

const token = process.env.OIDC_TEST_TOKEN ?? "";

describe(`the auth-oidc module behind ${ProfileController.name}`, () => {
  it("lets a request with a valid bearer token through", async () => {
    const response = await fetch(Url, {
      headers: { authorization: `Bearer ${token}` },
    });

    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(await response.json(), { sub: "user-1" });
  });

  it("answers 401 without a token and 403 for a tampered one", async () => {
    const without = await fetch(Url);
    const tampered = await fetch(Url, {
      headers: { authorization: `Bearer ${token.slice(0, -8)}AAAAAAAA` },
    });

    assert.deepStrictEqual([without.status, tampered.status], [401, 403]);
  });

  it("points to auth-jwt when asked to sign", async () => {
    await assert.rejects(
      SignRaw({ sub: "user-1" }),
      /does not sign tokens.*use @antelopejs\/auth-jwt/,
    );
  });
});
