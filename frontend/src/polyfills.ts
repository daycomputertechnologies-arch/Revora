import { Buffer } from "buffer";

type PolyfilledGlobal = {
  Buffer?: typeof Buffer;
  global?: typeof globalThis;
  process?: unknown;
};

const scope = globalThis as unknown as PolyfilledGlobal;

if (!scope.Buffer) {
  scope.Buffer = Buffer;
}

if (!scope.global) {
  scope.global = globalThis;
}

if (!scope.process) {
  scope.process = {
    browser: true,
    env: { NODE_ENV: "production" },
    version: "",
    versions: {},
    nextTick(callback: (...args: unknown[]) => void, ...args: unknown[]) {
      queueMicrotask(() => callback(...args));
    },
    cwd() {
      return "/";
    },
  };
}
