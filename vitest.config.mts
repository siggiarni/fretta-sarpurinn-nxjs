import { defineConfig } from "vitest/config";

/**
 * `npm test` runs the fast unit tests, which use fake feed responses.
 * `npm run test:feeds` (LIVE=1) runs only the live check against the real feeds.
 */
const live = Boolean(process.env.LIVE);

export default defineConfig({
  test: {
    environment: "node",
    include: live ? ["**/*.live.test.ts"] : ["**/*.test.ts"],
    exclude: live ? ["node_modules/**"] : ["node_modules/**", "**/*.live.test.ts"],
  },
});
