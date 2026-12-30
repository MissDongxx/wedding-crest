import { NextRequest, NextResponse } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';
import createIntlMiddleware from 'next-intl/middleware';

import { routing } from '@/core/i18n/config';

const intlMiddleware = createIntlMiddleware(routing);

// Paths that belonged to the former remove-watermark product line. They used
// to be live and indexed under the old brand, so requests are permanently
// redirected to the homepage instead of being left to 404. Matching is by
// whole path segment (see below) so `/blogging` is not caught by `/blog`.
const LEGACY_PREFIXES = [
  '/tools',
  '/blog',
  '/docs',
  '/shortcuts',
  '/showcases',
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const segments = pathname.split('/').filter(Boolean);
  const hasLocalePrefix = routing.locales.includes(segments[0]);
  const legacyPath = '/' + segments.slice(hasLocalePrefix ? 1 : 0).join('/');
  const isWeddingBlog =
    legacyPath === '/blog' ||
    legacyPath === '/blog/how-to-create-a-wedding-crest';
  const retired =
    !isWeddingBlog &&
    LEGACY_PREFIXES.some(
      (prefix) => legacyPath === prefix || legacyPath.startsWith(prefix + '/')
    );

  // Combine host, locale, slash and legacy alias changes into a single hop.
  // Keep the existing Thai entry point, including its wizard query parameters.
  const destination = retired
    ? '/'
    : legacyPath === '/examples'
      ? '/wedding-crest-examples'
      : segments[0] === 'th' && legacyPath === '/create'
        ? '/th/create'
        : legacyPath;
  const apex = 'weddingcrestdesign.com';
  const www = request.headers.get('host') === 'www.' + apex;
  if (www || pathname !== destination) {
    const url = new URL(request.url);
    if (www) {
      url.protocol = 'https:';
      url.host = apex;
    }
    url.pathname = destination;
    if (retired) url.search = '';
    return NextResponse.redirect(
      url,
      request.method === 'GET' || request.method === 'HEAD' ? 301 : 308
    );
  }

  const intlResponse = intlMiddleware(request);

  // Extract locale from pathname
  const locale = pathname.split('/')[1];
  const isValidLocale = routing.locales.includes(locale as any);
  const pathWithoutLocale = isValidLocale
    ? pathname.slice(locale.length + 1)
    : pathname;

  // Only check authentication for admin routes
  if (
    pathWithoutLocale.startsWith('/admin') ||
    pathWithoutLocale.startsWith('/settings') ||
    pathWithoutLocale.startsWith('/activity')
  ) {
    // Check if session cookie exists
    const sessionCookie = getSessionCookie(request);

    // If no session token found, redirect to sign-in
    if (!sessionCookie) {
      const signInUrl = new URL(
        isValidLocale ? `/${locale}/sign-in` : '/sign-in',
        request.url
      );
      // Add the current path (including search params) as callback - use relative path for multi-language support
      const callbackPath = pathWithoutLocale + request.nextUrl.search;
      signInUrl.searchParams.set('callbackUrl', callbackPath);
      return NextResponse.redirect(signInUrl);
    }

    // For admin routes, we need to check RBAC permissions
    // Note: Full permission check happens in the page/API route level
    // This is a lightweight session check to prevent unauthorized access
    // The detailed permission check (admin.access and specific permissions)
    // will be done in the layout or individual pages using requirePermission()
  }

  try {
    if (intlResponse) {
      intlResponse.headers.set('x-pathname', request.nextUrl.pathname);
      intlResponse.headers.set('x-url', request.url);

      // Remove Set-Cookie from public pages to allow caching
      // We exclude admin, settings, activity, and auth pages from this behavior
      if (
        !pathWithoutLocale.startsWith('/admin') &&
        !pathWithoutLocale.startsWith('/settings') &&
        !pathWithoutLocale.startsWith('/activity') &&
        !pathWithoutLocale.startsWith('/sign-') &&
        !pathWithoutLocale.startsWith('/auth')
      ) {
        intlResponse.headers.delete('Set-Cookie');

        // Cache-Control header for public pages
        const cacheControl =
          'public, s-maxage=3600, stale-while-revalidate=14400';

        intlResponse.headers.set('Cache-Control', cacheControl);
        intlResponse.headers.set('CDN-Cache-Control', cacheControl);
        intlResponse.headers.set('Cloudflare-CDN-Cache-Control', cacheControl);
      }
    }
  } catch (error) {
    console.error('Middleware header error:', error);
  }

  // For all other routes (including /, /sign-in, /sign-up, /sign-out), just return the intl response
  return intlResponse || NextResponse.next();
}

export const config = {
  matcher: '/((?!api|trpc|_next|_vercel|.*\\..*).*)',
};
