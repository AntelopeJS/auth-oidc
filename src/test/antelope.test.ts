import { defineConfig } from "@antelopejs/interface-core/config";

import { Audience, FakeProvider, rsaKey } from "./fake-provider";

const provider = new FakeProvider(rsaKey("module"));

export default defineConfig({
  name: "auth-oidc-test",
  cacheFolder: ".antelope/cache",
  modules: {
    local: {
      source: { type: "local", path: "." },
    },
    api: {
      source: {
        type: "package",
        package: "@antelopejs/api",
        version: ">=1.8.0 <1.9.0",
      },
      config: {
        publicBaseUrl: "http://127.0.0.1:5010",
        servers: [{ protocol: "http", host: "127.0.0.1", port: 5010 }],
      },
    },
  },
  test: {
    folder: "dist/test",
    async setup() {
      await provider.start();
      process.env.OIDC_TEST_TOKEN = provider.token();
      const issuers = [{ issuer: provider.issuer, audience: Audience }];
      return { modules: { local: { config: { issuers } } } };
    },
    async cleanup() {
      await provider.stop();
    },
  },
});
