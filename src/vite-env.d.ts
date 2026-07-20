/// <reference types="vite/client" />

/**
 * Ambient types for Vite's client environment.
 *
 * Without this, `import.meta.env` is untyped and side-effect CSS imports
 * (`import './styles/theme.css'`) fail to resolve under `strict`. Declared here
 * rather than by adding "vite/client" to tsconfig's `types` array, because that
 * array is owned by the scaffold.
 */
interface ImportMetaEnv {
  /** Convex deployment URL, injected by `convex dev`. Absent when offline. */
  readonly VITE_CONVEX_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
