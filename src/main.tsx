import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { ConvexAuthProvider } from '@convex-dev/auth/react';
import { App } from '@/App';
import './styles/theme.css';

/**
 * Entry point.
 *
 * Two mount paths, chosen by whether a deployment is actually configured:
 *
 *   - VITE_CONVEX_URL set   -> ConvexAuthProvider. The real app.
 *   - VITE_CONVEX_URL unset -> plain ConvexProvider against a placeholder URL,
 *                              which is enough for the demo-data shell to boot.
 *
 * The branch is not cosmetic. ConvexAuthProvider begins authenticating as soon
 * as it mounts, so pointing it at the placeholder would produce a permanently
 * failing auth loop instead of a usable offline shell — and the ability to work
 * on the UI with no backend running is a property worth keeping.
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
    {convexUrl ? (
      <ConvexAuthProvider client={convex}>
        <App />
      </ConvexAuthProvider>
    ) : (
      <ConvexProvider client={convex}>
        <App />
      </ConvexProvider>
    )}
  </StrictMode>,
);
