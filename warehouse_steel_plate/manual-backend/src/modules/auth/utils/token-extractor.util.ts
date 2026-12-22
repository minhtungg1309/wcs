import type { Request } from 'express';
import { ExtractJwt } from 'passport-jwt';

/** The parts of a request a token can be read from. */
export interface TokenSource {
  headers?: { authorization?: string; cookie?: string };
  method?: string;
  path?: string;
  url?: string;
}

/** Name of the httpOnly cookie the frontend sets at login. */
export const ACCESS_TOKEN_COOKIE = 'accessToken';

/**
 * Media downloads are loaded by the browser through <img>/<a> tags, which
 * cannot attach an Authorization header. Only these read-only GET routes may
 * authenticate with the session cookie, so state-changing routes stay
 * header-only and are not exposed to cross-site request forgery.
 */
const COOKIE_AUTH_PATH = /^(?:\/api)?\/media\/(?:file|manual-wms-docs)\//;

const fromBearerHeader = ExtractJwt.fromAuthHeaderAsBearerToken();

function readCookie(header: unknown, name: string): string | null {
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return value ? decodeURIComponent(value) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function canUseCookie(req: TokenSource): boolean {
  const path = req.path ?? req.url;
  return (
    req.method === 'GET' &&
    typeof path === 'string' &&
    COOKIE_AUTH_PATH.test(path)
  );
}

/** Bearer header first; the session cookie only for media downloads. */
export function extractAccessToken(req: TokenSource): string | null {
  const bearer = fromBearerHeader(req as Request);
  if (bearer) return bearer;
  if (!canUseCookie(req)) return null;
  return readCookie(req.headers?.cookie, ACCESS_TOKEN_COOKIE);
}
