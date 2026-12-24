import { Controller, Get } from "@antelopejs/interface-api";
import {
  type AuthSource,
  CreateAuthDecorator,
  type JsonObject,
} from "@antelopejs/interface-auth";

const bearer: AuthSource = (request) =>
  request.headers.authorization?.replace(/^Bearer /i, "");

const User = CreateAuthDecorator({ source: bearer });

export class ProfileController extends Controller("/me") {
  @Get("/")
  me(@User() claims: JsonObject): JsonObject {
    return claims;
  }
}

export function construct(): void {}

export function destroy(): void {}

export function start(): void {}

export function stop(): void {}
