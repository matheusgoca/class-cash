// Config do `npm run test:dates`: a config normal do projeto + o setup que fixa o relógio em FAKE_NOW.
// Concorrência limitada à metade dos núcleos: com o padrão do Vitest (núcleos − 1) os testes com jsdom e userEvent
// disputam CPU e, com a máquina ocupada, estouram o tempo (P1 de 07/12). Só vale aqui; o CI usa a config normal.
// TEST_DATES_WORKERS sobrescreve (ex.: TEST_DATES_WORKERS=2 numa máquina mais fraca).
import { availableParallelism } from "node:os";
import { mergeConfig } from "vitest/config";
import viteConfig from "../../vite.config";
import { datesWorkers } from "../test-dates-lib.mjs";

const base = viteConfig({ mode: "test", command: "serve" });

export default mergeConfig(base, {
  test: {
    setupFiles: ["scripts/test-dates/fake-now.setup.ts"],
    maxWorkers: datesWorkers(process.env.TEST_DATES_WORKERS, availableParallelism()),
    minWorkers: 1,
  },
});
