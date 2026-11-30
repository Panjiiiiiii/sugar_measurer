import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // The browser test launches a real Chrome/Edge; give it room.
    testTimeout: 30_000,
  },
});
