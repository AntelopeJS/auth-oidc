import assert from "node:assert";
import { join } from "node:path";
import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";

const Image =
  process.env.KEYCLOAK_TEST_IMAGE ?? "quay.io/keycloak/keycloak:26.8.4";
const Realm = join(__dirname, "../../playground/keycloak-realm.json");
const Port = 8080;
const Admin = "admin";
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
      .withEnvironment({
        KC_BOOTSTRAP_ADMIN_USERNAME: Admin,
        KC_BOOTSTRAP_ADMIN_PASSWORD: Admin,
      })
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
    return await this.passwordGrant("antelopejs", "web", "ada", "playground");
  }

  /** Makes Keycloak sign with a new key, as its administrator would. */
  async rotateKey(): Promise<void> {
    const { access_token } = await this.passwordGrant(
      "master",
      "admin-cli",
      Admin,
      Admin,
    );
    const response = await fetch(
      `${this.url}/admin/realms/antelopejs/components`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${access_token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "rotated",
          providerId: "rsa-generated",
          providerType: "org.keycloak.keys.KeyProvider",
          config: { priority: ["200"], algorithm: ["RS256"] },
        }),
      },
    );
    assert.strictEqual(response.status, 201);
  }

  private async passwordGrant(
    realm: string,
    client: string,
    username: string,
    password: string,
  ): Promise<Tokens> {
    const response = await fetch(
      `${this.url}/realms/${realm}/protocol/openid-connect/token`,
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: client,
          username,
          password,
        }),
      },
    );
    const tokens: unknown = await response.json();
    assert.ok(isTokens(tokens), JSON.stringify(tokens));
    return tokens;
  }
}
