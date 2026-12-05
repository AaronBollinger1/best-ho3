// middleware.js · Renommée markdown for agents (Vercel Routing Middleware; runs before the filesystem).
import { markdownForAgents } from './markdown-for-agents.mjs';

export const config = { matcher: ['/((?!api/|_vercel/|.*\\.[a-z0-9]+$).*)'] };

export default function middleware(request) {
  return markdownForAgents(request) ?? undefined;
}
