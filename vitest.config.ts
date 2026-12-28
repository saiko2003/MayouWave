import path from 'node:path';
import { defineConfig } from 'vitest/config';
export default defineConfig({ resolve: { alias: { '@shared': path.resolve('src/shared'), electron: path.resolve('tests/unit/electron-stub.ts') } }, test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 20000, reporters: ['default'] } });
