import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildUserManageActions, UserManageModal } from './UserManageModal';

describe('UserManageModal', () => {
  const sampleMember = {
    id: 'm-1',
    name: 'Arjun Mehta',
    email: 'arjun@college.edu',
    enrollmentId: 'BT25CSE027',
    branch: 'CSE',
    academicYear: '2029',
    membershipType: 'official',
    mentorId: 'mentor-001',
    status: 'active',
  };

  it('renders email, tier, mentor, and enrollment ID inside the small management window', () => {
    const html = renderToStaticMarkup(
      <UserManageModal
        target={sampleMember}
        kind="member"
        mentorName="Vikram Nair"
        onClose={vi.fn()}
        onResendInvite={vi.fn()}
        onResetPassword={vi.fn()}
        onPromoteToMentor={vi.fn()}
        onPromoteToCore={vi.fn()}
        onDemoteCore={vi.fn()}
        onToggleStatus={vi.fn()}
      />
    );
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('Arjun Mehta');
    expect(text).toContain('arjun@college.edu');
    expect(text).toContain('Official');
    expect(text).toContain('Vikram Nair');
    expect(text).toContain('BT25CSE027');
    expect(text).toContain('Promote to ACM Core');
  });

  it('builds confirmation-gated actions for members and respects Core self/last-active guards', () => {
    const onPromoteToCore = vi.fn();
    const memberActions = buildUserManageActions({
      target: sampleMember,
      kind: 'member',
      onResendInvite: vi.fn(),
      onResetPassword: vi.fn(),
      onPromoteToMentor: vi.fn(),
      onPromoteToCore,
      onDemoteCore: vi.fn(),
      onToggleStatus: vi.fn(),
    });
    const promoteCore = memberActions.find((a) => a.id === 'promote-core');
    expect(promoteCore?.confirmText).toContain('Arjun Mehta');
    promoteCore?.run();
    expect(onPromoteToCore).toHaveBeenCalledWith('m-1');

    const selfCoreActions = buildUserManageActions({
      target: { id: 'core-1', name: 'Self Core', status: 'active' },
      kind: 'core',
      isSelf: true,
      onResendInvite: vi.fn(),
      onResetPassword: vi.fn(),
      onPromoteToMentor: vi.fn(),
      onPromoteToCore: vi.fn(),
      onDemoteCore: vi.fn(),
      onToggleStatus: vi.fn(),
    });
    expect(selfCoreActions.map((a) => a.id)).toEqual(['reset-password']);
  });

  it('includes confirmation-gated Cancel Invite action for pending invited users', () => {
    const onCancelInvite = vi.fn();
    const invitedUser = {
      id: 'm-inv',
      name: 'Pending Invite',
      email: '',
      status: 'invited',
    };
    const actions = buildUserManageActions({
      target: invitedUser,
      kind: 'member',
      onResendInvite: vi.fn(),
      onCancelInvite,
      onResetPassword: vi.fn(),
      onPromoteToMentor: vi.fn(),
      onPromoteToCore: vi.fn(),
      onDemoteCore: vi.fn(),
      onToggleStatus: vi.fn(),
    });
    const cancelAct = actions.find((a) => a.id === 'cancel-invite');
    expect(cancelAct).toBeDefined();
    expect(cancelAct?.confirmText).toContain('Pending Invite');
    expect(actions.find((a) => a.id === 'reset-password')).toBeUndefined();
    cancelAct?.run();
    expect(onCancelInvite).toHaveBeenCalledWith(invitedUser);
  });

  it('renders mentor details and builds confirmation-gated mentor actions', () => {
    const onDemoteMentor = vi.fn();
    const onPromoteToCore = vi.fn();
    const sampleMentor = {
      id: 'mentor-001',
      name: 'Vikram Nair',
      email: 'mentor.a@acm.college.edu',
      enrollmentId: 'BT24CSE010',
      branch: 'CSE',
      academicYear: '2026',
      year: '3rd',
      assignedCount: 4,
      specialization: ['Graphs', 'DP'],
      status: 'active',
    };
    const html = renderToStaticMarkup(
      <UserManageModal
        target={sampleMentor}
        kind="mentor"
        onClose={vi.fn()}
        onResendInvite={vi.fn()}
        onResetPassword={vi.fn()}
        onPromoteToMentor={vi.fn()}
        onDemoteMentor={onDemoteMentor}
        onPromoteToCore={onPromoteToCore}
        onDemoteCore={vi.fn()}
        onToggleStatus={vi.fn()}
      />
    );
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('Club Mentor');
    expect(text).toContain('Assigned Mentees');
    expect(text).toContain('Graphs, DP');
    expect(text).toContain('Demote to Member');
    expect(text).toContain('Promote to ACM Core');

    const mentorActions = buildUserManageActions({
      target: sampleMentor,
      kind: 'mentor',
      onResendInvite: vi.fn(),
      onResetPassword: vi.fn(),
      onPromoteToMentor: vi.fn(),
      onDemoteMentor,
      onPromoteToCore,
      onDemoteCore: vi.fn(),
      onToggleStatus: vi.fn(),
    });
    const demoteAct = mentorActions.find((a) => a.id === 'demote-member');
    expect(demoteAct?.confirmText).toContain('Vikram Nair');
    demoteAct?.run();
    expect(onDemoteMentor).toHaveBeenCalledWith('mentor-001');
  });
});
