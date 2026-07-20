import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { App } from '@/App';
import './styles/theme.css';

/**
 * Entry point.
 *
 * The Convex client is constructed here and provided to the tree, but the shell
 * itself renders entirely from demo data — nothing below this file calls a
 * Convex hook yet. That is intentional: the UI must come up even with no
 * deployment configured, so the app is developable before the backend exists.
 */
const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;

if (!convexUrl) {
  // A warning, not a throw: the shell is fully usable on demo data, and failing
  // hard here would block UI work whenever `convex dev` isn't running.
  console.warn(
    '[ACHA] VITE_CONVEX_URL is not set — running on demo data. ' +
      'Start `npx convex dev` to generate it.',
  );
}

// The client needs *some* URL. A placeholder keeps the provider mountable while
// offline; requests fail rather than the whole app failing to boot.
const convex = new ConvexReactClient(convexUrl ?? 'https://placeholder.convex.cloud');

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('[ACHA] Root element #root not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <ConvexProvider client={convex}>
      <App />
    </ConvexProvider>
  </StrictMode>,
);
