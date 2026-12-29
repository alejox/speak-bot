import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    // Room for more than one slow wait (asyncUtilTimeout in test/setup.ts) in a test.
    testTimeout: 30_000,
  },
});
