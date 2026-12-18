import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminClubNoticesPanel, AdminNoticeComposer } from './AdminClubNoticesCard';

describe('AdminClubNoticesCard', () => {
  it('renders nothing when composer is closed and renders form when open', () => {
    const closed = renderToStaticMarkup(
      <AdminNoticeComposer
        open={false}
        title=""
        message=""
        submitting={false}
        onTitleChange={vi.fn()}
        onMessageChange={vi.fn()}
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(closed).toBe('');

    const opened = renderToStaticMarkup(
      <AdminNoticeComposer
        open
        title="Mock Contest"
        message="Starts at 7 PM."
        submitting={false}
        onTitleChange={vi.fn()}
        onMessageChange={vi.fn()}
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(opened).toContain('Post Notice to All Club Members');
    expect(opened).toContain('To: All Club Members');
    expect(opened).toContain('Mock Contest');
    expect(opened).toContain('Starts at 7 PM.');
  });

  it('renders recent notices or an empty state inside the overview notices panel', () => {
    const emptyHtml = renderToStaticMarkup(
      <AdminClubNoticesPanel
        notices={[]}
        composerOpen={false}
        onToggleComposer={vi.fn()}
      />
    );
    expect(emptyHtml).toContain('Club Notices');
    expect(emptyHtml).toContain('No club-wide notices posted yet.');

    const populatedHtml = renderToStaticMarkup(
      <AdminClubNoticesPanel
        notices={[
          {
            id: 'notif-1',
            title: 'Weekly Sync',
            message: 'All batches meet in Hall A.',
            createdAt: '2026-12-18T12:00:00Z',
          },
        ]}
        composerOpen={false}
        onToggleComposer={vi.fn()}
      />
    );
    expect(populatedHtml).toContain('Weekly Sync');
    expect(populatedHtml).toContain('All batches meet in Hall A.');
    expect(populatedHtml).toContain('2026-12-18');
  });
});
