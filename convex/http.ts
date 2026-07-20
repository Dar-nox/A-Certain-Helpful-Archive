import { httpRouter } from 'convex/server';
import { auth } from './auth';

/**
 * HTTP routes. Convex Auth needs a handful of its own endpoints (token
 * exchange, OAuth callbacks if providers are added later); `addHttpRoutes`
 * registers them.
 *
 * Nothing vault-related should ever be exposed here. HTTP actions do not go
 * through the `authedVaultQuery` builders, so an endpoint added to this router
 * would bypass the §2d visibility machinery entirely.
 */
const http = httpRouter();

auth.addHttpRoutes(http);

export default http;
