import path from "path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Kept separate from `vite.config.ts` so the build config carries no test
// concerns and `base`/`manifest`/`outDir` cannot affect a test run.
export default defineConfig({
	plugins: [react()],
	resolve: { alias: { "@": path.resolve(__dirname, "src") } },
	test: {
		environment: "jsdom",
		globals: true,
		setupFiles: ["./src/test/setup.ts"],
		include: ["src/**/*.test.{ts,tsx}"],
		css: false,
		// The wizard suites drive whole forms through jsdom, and under a full
		// parallel run a single test can pass 5s while every file runs at once —
		// failing on load, not on behaviour, and passing alone. 20s is headroom
		// for that, not a tolerance for slow code: a hung test still fails.
		testTimeout: 20000,
	},
});
