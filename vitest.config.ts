import { defineConfig } from "vitest/config";
import path from "node:path";

const testDb = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:5432/gymdesk_test";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    fileParallelism: false,
    globalSetup: ["./tests/global-setup.ts"],
    env: { DATABASE_URL: testDb, APP_TIMEZONE: "Asia/Kolkata" },
  },
});
