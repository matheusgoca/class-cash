// Config do `npm run test:dates`: a config normal do projeto + o setup que fixa o relógio em FAKE_NOW.
import { mergeConfig } from "vitest/config";
import viteConfig from "../../vite.config";

const base = viteConfig({ mode: "test", command: "serve" });

export default mergeConfig(base, {
  test: { setupFiles: ["scripts/test-dates/fake-now.setup.ts"] },
});
