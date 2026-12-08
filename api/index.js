import { getApp } from '../server/app.js';

/**
 * Entrada serverless para Vercel: reenvía cada request al handler de la app
 * (el mismo que usa `node server.mjs` en local).
 */
export default function handler(request, response) {
  return getApp().handler(request, response);
}
