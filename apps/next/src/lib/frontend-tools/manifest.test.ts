import { describe, expect, it } from "vitest";
import { getManifestFrontendTools } from "./manifest";

describe("frontend tool manifest", () => {
  it("ships a default browser notice tool for MCP discovery", () => {
    expect(getManifestFrontendTools()).toContainEqual(
      expect.objectContaining({
        name: "show_frontend_notice",
        description: expect.stringContaining("CrystalCrucible"),
      }),
    );
  });
});
