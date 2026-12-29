import assert from "node:assert";
import { join } from "node:path";
import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";

const Image = "quay.io/keycloak/keycloak:26.8.4";
const Realm = join(__dirname, "../../playground/keycloak-realm.json");
const Port = 8080;
const StartupTimeoutMs = 180_000;

interface Tokens {
  access_token: string;
  refresh_token: string;
}

function isTokens(value: unknown): value is Tokens {
  return (
    typeof value === "object" &&
    value !== null &&
    "access_token" in value &&
    typeof value.access_token === "string" &&
    "refresh_token" in value &&
    typeof value.refresh_token === "string"
  );
}

/** A real Keycloak with the realm of the playground. */
export class Keycloak {
  private constructor(
    private readonly container: StartedTestContainer,
    private readonly url: string,
  ) {}

  static async start(): Promise<Keycloak> {
    const container = await new GenericContainer(Image)
      .withCommand(["start-dev", "--import-realm"])
      .withCopyFilesToContainer([
        { source: Realm, target: "/opt/keycloak/data/import/realm.json" },
      ])
      .withExposedPorts(Port)
      .withWaitStrategy(Wait.forHttp("/realms/antelopejs", Port))
      .withStartupTimeout(StartupTimeoutMs)
      .start();
    const url = `http://${container.getHost()}:${container.getMappedPort(Port)}`;
    return new Keycloak(container, url);
  }

  get issuer(): string {
    return `${this.url}/realms/antelopejs`;
  }

  async stop(): Promise<void> {
    await this.container.stop();
  }

  /** The tokens of the user of the playground, signed with the active key. */
  async signIn(): Promise<Tokens> {
    const response = await fetch(
      `${this.url}/realms/antelopejs/protocol/openid-connect/token`,
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "web",
          username: "ada",
          password: "playground",
        }),
      },
    );
    const tokens: unknown = await response.json();
    assert.ok(isTokens(tokens), JSON.stringify(tokens));
    return tokens;
  }
}
