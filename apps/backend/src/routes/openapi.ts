import { Router } from 'express';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'ACM CodeHub API',
    version: '1.0.0',
    description:
      'Centralized Competitive Programming Management Platform REST API backed by GitHub/Local JSON storage.',
  },
  servers: [{ url: '/api' }],
  paths: {
    '/health': { get: { summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/auth/login': { post: { summary: 'Login with email and password' } },
    '/auth/me': { get: { summary: 'Get authenticated user profile' } },
    '/users': { get: { summary: 'List visible users' }, post: { summary: 'Create user (Core)' } },
    '/mentors': { get: { summary: 'List mentors' } },
    '/mentors/assign': { post: { summary: 'Assign member to mentor (Core)' } },
    '/profiles/connect': { post: { summary: 'Connect LeetCode/Codeforces/CodeChef handles' } },
    '/profiles/{id}/sync': { post: { summary: 'Synchronize member CP profile' } },
    '/potd/rotation': { get: { summary: 'Get daily mentor POTD rotation schedule' }, put: { summary: 'Update rotation order (Core)' } },
    '/potd/today': { get: { summary: "Get today's POTD" } },
    '/potd': { post: { summary: 'Publish POTD for all members (turn-assigned Mentor or Core)' } },
    '/potd/auto-detect': { post: { summary: 'Sync CP handles and auto-detect today’s POTD submission' } },
    '/potd/submit': { post: { summary: 'Submit POTD completion proof' } },
    '/potd/verify': { post: { summary: 'Verify/reject POTD submission (Mentor/Core)' } },
    '/analytics/member/{id}': { get: { summary: 'Member progress analytics' } },
    '/analytics/mentor/{id}': { get: { summary: 'Mentor group analytics & weak topics' } },
    '/analytics/club': { get: { summary: 'ACM Core club-wide analytics' } },
    '/analytics/contests/daily': { get: { summary: 'Daily club contest participation breakdown (Core)' } },
    '/leaderboard': { get: { summary: 'Multi-mode leaderboards' } },
    '/admin/audit-logs': { get: { summary: 'Audit logs (Core)' } },
    '/admin/settings': { get: { summary: 'Get settings' }, patch: { summary: 'Update settings' } },
  },
};

export function createDocsRouter() {
  const router = Router();
  router.get('/docs.json', (_req, res) => {
    res.json(openApiSpec);
  });
  router.get('/docs', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html>
<head><title>ACM CodeHub API Docs</title></head>
<body style="font-family:system-ui;background:#09090b;color:#e4e4e7;padding:2rem">
<h1>ACM CodeHub REST API</h1>
<p>OpenAPI 3.0 specification available at <a style="color:#22d3ee" href="/api/docs.json">/api/docs.json</a></p>
<pre style="background:#18181b;padding:1rem;border-radius:8px;overflow:auto">${JSON.stringify(openApiSpec, null, 2)}</pre>
</body>
</html>`);
  });
  return router;
}
