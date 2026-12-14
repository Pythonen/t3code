import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { hasCloudPublicConfig, resolveCloudPublicConfig } from "./publicConfig.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("hasCloudPublicConfig", () => {
  it("stays off in this fork even when Connect keys and a desktop config are present", () => {
    vi.stubEnv("VITE_CLERK_PUBLISHABLE_KEY", `pk_live_${btoa("clerk.example.com$")}`);
    vi.stubEnv("VITE_CLERK_JWT_TEMPLATE", "t3-relay");
    vi.stubEnv("VITE_T3CODE_RELAY_URL", "https://relay.example.test");
    vi.stubGlobal("window", {
      location: new URL("https://example.com"),
      desktopBridge: {
        connectConfig: {
          clerkPublishableKey: `pk_live_${btoa("clerk.example.com$")}`,
          clerkJwtTemplate: "desktop",
          relayUrl: "https://relay.example.com",
        },
      },
    });

    expect(hasCloudPublicConfig()).toBe(false);
    expect(resolveCloudPublicConfig()).toMatchObject({
      clerkPublishableKey: null,
      clerkJwtTemplate: null,
      relayUrl: null,
    });
  });
});
