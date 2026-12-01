// Usado só por `npm run test:dates`: fixa o relógio (apenas o Date) na data de FAKE_NOW antes de cada arquivo de teste.
// Testes que já fixam o próprio relógio (vi.setSystemTime) continuam valendo: o deles vem depois e vence.
import { vi } from "vitest";

const fakeNow = process.env.FAKE_NOW;
if (fakeNow) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(fakeNow));
}
