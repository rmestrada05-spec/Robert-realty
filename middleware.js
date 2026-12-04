// Serve the Sable homepage at sable.estate/ without changing the URL.
// Vercel Routing Middleware runs before the filesystem, so it can show /sable/ at the root.
export const config = { matcher: '/' };

export default function middleware(request) {
  const host = (request.headers.get('host') || '').toLowerCase();
  if (/(^|\.)sable\.estate$/.test(host)) {
    return new Response(null, { headers: { 'x-middleware-rewrite': new URL('/sable/', request.url).toString() } });
  }
  return new Response(null, { headers: { 'x-middleware-next': '1' } });
}
