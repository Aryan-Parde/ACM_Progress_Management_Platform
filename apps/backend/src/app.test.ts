import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { AppConfig } from './config.js';
import { LocalFileStorageService } from './storage/index.js';

describe('ACM CodeHub API integration & RBAC', () => {
  let tmpRoot: string;
  let dataDir: string;
  let authDir: string;
  let app: Awaited<ReturnType<typeof createApp>>['app'];

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'acm-codehub-api-'));
    dataDir = path.join(tmpRoot, 'data');
    authDir = path.join(tmpRoot, 'auth');
    const storage = new LocalFileStorageService(dataDir, 1000);

    await storage.write('users/core.json', [
      {
        id: 'core-001',
        name: 'Ananya Verma',
        email: 'core@acm.college.edu',
        role: 'core',
        title: 'ACM Chair',
        branch: 'CSE',
        academicYear: '2026',
        joinedAt: '2025-08-01',
        status: 'active',
      },
    ]);

    await storage.write('users/mentors.json', [
      {
        id: 'mentor-001',
        name: 'Vikram Nair',
        email: 'mentor.a@acm.college.edu',
        role: 'mentor',
        branch: 'CSE',
        academicYear: '2026',
        specialization: ['Graphs', 'DP'],
        maxCapacity: 15,
        joinedAt: '2025-08-01',
        status: 'active',
      },
      {
        id: 'mentor-002',
        name: 'Priya Iyer',
        email: 'mentor.b@acm.college.edu',
        role: 'mentor',
        branch: 'IT',
        academicYear: '2026',
        specialization: ['Trees', 'Greedy'],
        maxCapacity: 15,
        joinedAt: '2025-08-01',
        status: 'active',
      },
    ]);

    await storage.write('users/members/member-001.json', {
      id: 'member-001',
      name: 'Aarav Sharma',
      email: 'aarav@college.edu',
      role: 'member',
      branch: 'CSE',
      academicYear: '2026',
      semester: 'Fall 2026',
      mentorId: 'mentor-001',
      joinedAt: '2026-08-01',
      platforms: { leetcode: 'aarav_lc', codeforces: 'aarav_cf' },
      status: 'active',
      emailVerified: true,
    });

    await storage.write('users/members/member-002.json', {
      id: 'member-002',
      name: 'Diya Patel',
      email: 'diya@college.edu',
      role: 'member',
      branch: 'IT',
      academicYear: '2026',
      semester: 'Fall 2026',
      mentorId: 'mentor-002',
      joinedAt: '2026-08-01',
      platforms: { leetcode: 'diya_lc' },
      status: 'active',
      emailVerified: true,
    });

    const today = new Date().toISOString().slice(0, 10);
    const [y, m, d] = today.split('-');
    const todayPotd = {
      id: 'POTD-2026-001',
      date: today,
      title: 'Two Sum',
      platform: 'LeetCode',
      difficulty: 'Easy',
      topics: ['Arrays'],
      url: 'https://leetcode.com/problems/two-sum/',
      deadline: `${today}T23:59:59`,
      createdBy: 'core-001',
      createdAt: new Date().toISOString(),
      status: 'published',
    };
    await storage.write('potds/rotation.json', {
      anchorDate: today,
      mentorOrder: ['mentor-001', 'mentor-002'],
      overrides: {},
    });
    await storage.write(`potds/${y}/${m}-${d}.json`, todayPotd);
    await storage.write('potds/history.json', [todayPotd]);
    await storage.write('achievements/definitions.json', []);

    const config: AppConfig = {
      port: 0,
      nodeEnv: 'test',
      frontendUrl: 'http://localhost:5173',
      jwtSecret: 'test-secret',
      storageDriver: 'local',
      dataDir,
      authStoreDir: authDir,
      github: { token: '', owner: '', repo: '', branch: 'main' },
      enableCron: false,
      allowLiveCpFetch: false,
    };

    const created = await createApp({ config, storage });
    app = created.app;
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  async function loginAs(email: string) {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'CodeHub@123' });
    expect(res.status).toBe(200);
    return res.body.token as string;
  }

  it('enforces RBAC across Core, Mentor, and Member roles', async () => {
    const coreToken = await loginAs('core@acm.college.edu');
    const mentorAToken = await loginAs('mentor.a@acm.college.edu');
    const memberToken = await loginAs('aarav@college.edu');

    // Member cannot publish POTDs or access Core overview
    const memberPotd = await request(app)
      .post('/api/potd')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        date: '2026-12-10',
        title: 'Unauthorized',
        platform: 'LeetCode',
        url: 'https://leetcode.com/problems/3sum/',
        difficulty: 'Medium',
        topics: ['Arrays'],
      });
    expect(memberPotd.status).toBe(403);

    // Mentor A can view own mentee's full analytics, but not Mentor B's
    const ownMentee = await request(app)
      .get('/api/analytics/member/member-001')
      .set('Authorization', `Bearer ${mentorAToken}`);
    expect(ownMentee.status).toBe(200);

    const memberAdmin = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(memberAdmin.status).toBe(403);

    // Mentor A cannot view Mentor B's assigned member
    const crossMentor = await request(app)
      .get('/api/analytics/member/member-002')
      .set('Authorization', `Bearer ${mentorAToken}`);
    expect(crossMentor.status).toBe(403);

    // Core can reassign member-002 to mentor-001 and history is preserved
    const assignRes = await request(app)
      .post('/api/mentors/assign')
      .set('Authorization', `Bearer ${coreToken}`)
      .send({
        memberId: 'member-002',
        mentorId: 'mentor-001',
        reason: 'Semester balancing',
      });
    expect(assignRes.status).toBe(200);

    const historyRes = await request(app)
      .get('/api/mentors/assignments/history')
      .set('Authorization', `Bearer ${coreToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.history).toHaveLength(1);
    expect(historyRes.body.history[0].newMentorId).toBe('mentor-001');
  });

  it('supports POTD submission -> Mentor verification -> Leaderboard (Core-only)', async () => {
    const coreToken = await loginAs('core@acm.college.edu');
    const mentorAToken = await loginAs('mentor.a@acm.college.edu');
    const memberToken = await loginAs('aarav@college.edu');

    const todayRes = await request(app)
      .get('/api/potd/today')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.potd.id).toBe('POTD-2026-001');

    const submitRes = await request(app)
      .post('/api/potd/submit')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        potdId: 'POTD-2026-001',
        date: todayRes.body.potd.date,
        proofUrl: 'https://leetcode.com/submissions/detail/123/',
        notes: 'O(n) hash map solution',
      });
    expect(submitRes.status).toBe(201);
    // Marking solved does not auto-verify
    expect(['Submitted', 'Late']).toContain(submitRes.body.submission.status);

    const verifyRes = await request(app)
      .post('/api/potd/verify')
      .set('Authorization', `Bearer ${mentorAToken}`)
      .send({
        memberId: 'member-001',
        submissionId: submitRes.body.submission.id,
        decision: 'Verified',
        comment: 'Clean implementation',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.submission.status).toBe('Verified');

    const memberLbRes = await request(app)
      .get('/api/leaderboard?type=acm-potd')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(memberLbRes.status).toBe(403);

    const mentorLbRes = await request(app)
      .get('/api/leaderboard?type=acm-potd')
      .set('Authorization', `Bearer ${mentorAToken}`);
    expect(mentorLbRes.status).toBe(403);

    const lbRes = await request(app)
      .get('/api/leaderboard?type=acm-potd')
      .set('Authorization', `Bearer ${coreToken}`);
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.entries[0].memberId).toBe('member-001');
    expect(lbRes.body.entries[0].potdsVerified).toBe(1);
  });

  it('serves multi-platform contest calendar events to authenticated users', async () => {
    const memberToken = await loginAs('aarav@college.edu');
    const res = await request(app)
      .get('/api/analytics/contests/calendar')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.events)).toBe(true);
    expect(res.body.events.length).toBeGreaterThan(0);
    const platforms = new Set(res.body.events.map((e: { platform: string }) => e.platform));
    expect(platforms.has('LeetCode')).toBe(true);
    expect(platforms.has('Codeforces')).toBe(true);
    expect(platforms.has('CodeChef')).toBe(true);
    expect(platforms.has('AtCoder')).toBe(true);
  });
});
