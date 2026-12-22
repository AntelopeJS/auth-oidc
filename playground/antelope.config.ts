import { defineConfig } from "@antelopejs/interface-core/config";

export default defineConfig({
  name: "playground",
  modules: {
    playground: {
      source: {
        type: "local",
        path: ".",
        installCommand: ["npx tsc"],
      },
    },
    "auth-oidc": {
      source: {
        type: "local",
        path: "..",
        installCommand: ["npx tsc"],
      },
      config: {
        issuers: [
          {
            issuer:
              process.env.OIDC_ISSUER ??
              "http://127.0.0.1:8080/realms/antelopejs",
            audience: process.env.OIDC_AUDIENCE ?? "my-api",
          },
        ],
      },
    },
    "@antelopejs/api": {
      source: {
        type: "package",
        package: "@antelopejs/api",
        version: "^1.3.0",
      },
      config: {
        servers: [
          {
            protocol: "http",
            port: "5010",
          },
        ],
      },
    },
  },
});
