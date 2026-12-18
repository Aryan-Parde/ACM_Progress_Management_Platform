import { Megaphone, Send } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';

/**
 * Inline composer card shown in the main administrator Overview to broadcast
 * a club-wide notice to every member.
 */
export function AdminNoticeComposer({
  open,
  title,
  message,
  submitting,
  onTitleChange,
  onMessageChange,
  onCancel,
  onSubmit,
}) {
  if (!open) return null;

  return (
    <GlimpseCard delayMs={0} className="p-5">
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-[#FFAB00]" />
            <h2 className="text-sm font-semibold text-[#1C252E]">
              Post Notice to All Club Members
            </h2>
          </div>
          <span className="rounded-full border border-[#006FEE]/25 bg-[#006FEE]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0052CC]">
            To: All Club Members
          </span>
        </div>

        <input
          required
          minLength={2}
          maxLength={160}
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="Notice title..."
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
        />

        <textarea
          required
          minLength={3}
          maxLength={4000}
          rows={3}
          value={message}
          onChange={(e) => onMessageChange(e.target.value)}
          placeholder="Write notice details for all club members..."
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
        />

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#637381] transition hover:bg-[#F4F6F8]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Posting...' : 'Post Notice to All Members'}
          </button>
        </div>
      </form>
    </GlimpseCard>
  );
}

/**
 * Displays recently broadcast club-wide notices inside the main administrator's
 * Overview alongside a quick trigger to compose a new notice.
 */
export function AdminClubNoticesPanel({ notices, composerOpen, onToggleComposer }) {
  return (
    <GlimpseCard delayMs={0} className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-[#FFAB00]" />
          <div>
            <h2 className="text-base font-semibold text-[#1C252E]">
              Club Notices
            </h2>
            <p className="text-xs text-[#637381]">
              Broadcast announcements delivered to every member&apos;s dashboard and notification bell.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleComposer}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8]"
        >
          <Megaphone className="h-3.5 w-3.5 text-[#FFAB00]" />
          {composerOpen ? 'Hide Composer' : 'Post Notice'}
        </button>
      </div>

      {notices.length === 0 ? (
        <p className="text-sm text-[#919EAB]">
          No club-wide notices posted yet.
        </p>
      ) : (
        <div className="max-h-[240px] space-y-2.5 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {notices.slice(0, 6).map((n) => (
            <div
              key={n.id}
              className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-3.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1C252E]">{n.title}</span>
                <span className="font-num shrink-0 text-[11px] text-[#919EAB]">
                  {String(n.createdAt ?? '').slice(0, 10)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#637381]">
                {n.message}
              </p>
            </div>
          ))}
        </div>
      )}
    </GlimpseCard>
  );
}
