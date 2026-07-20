import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

const alias = {
  '@': fileURLToPath(new URL('./src', import.meta.url)),
  '@convex': fileURLToPath(new URL('./convex', import.meta.url)),
};

/*
  Two projects, because the two halves of this codebase need genuinely
  different runtimes:

    - `web`    — React components under jsdom, with a DOM setup file that
                 stubs ResizeObserver and pointer capture.
    - `convex` — backend functions under edge-runtime, which is what
                 convex-test emulates. There is no DOM here, so the web
                 setup file must NOT load: it touches `Element.prototype`
                 and would throw at import time, taking the whole suite
                 (including the GM/player visibility tests) down with it.

  A single top-level `setupFiles` applies to every environment, which is
  exactly that failure. Keep them separated.
*/
export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'web',
          globals: true,
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.{test,spec}.{ts,tsx}'],
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'convex',
          globals: true,
          environment: 'edge-runtime',
          include: ['convex/**/*.{test,spec}.ts'],
          server: { deps: { inline: ['convex-test'] } },
        },
      },
    ],
  },
});
