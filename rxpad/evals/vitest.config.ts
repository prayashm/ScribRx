import { mergeConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import base from '../vite.config';

export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ['evals/**/*.eval.ts'],
      testTimeout: 1_200_000,
    },
  })
);
