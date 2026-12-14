import {
  createProductPolicy,
  parseProductEdition,
  type ProductPolicy,
} from '../productPolicy';

/**
 * Build-time compatibility helper. New runtime code should receive a ProductPolicy
 * from the application composition root instead of importing this module directly.
 */
export const defaultProductPolicy: ProductPolicy = createProductPolicy(
  parseProductEdition(import.meta.env.VITE_APP_EDITION || 'full')
);
