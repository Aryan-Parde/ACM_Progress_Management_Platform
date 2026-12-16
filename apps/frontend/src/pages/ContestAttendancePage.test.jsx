import { describe, expect, it } from 'vitest';
import { buildContestSyncPayload } from './ContestAttendancePage';

describe('buildContestSyncPayload', () => {
    it('sends selected date and platform when contestId is empty', () => {
        expect(
            buildContestSyncPayload({
                date: '2026-12-14',
                platform: 'Codeforces',
                contestId: '  ',
            })
        ).toEqual({
            date: '2026-12-14',
            platform: 'Codeforces',
            contestId: undefined,
        });
    });

    it('prioritizes contestId and clears date when a specific contest ID is provided', () => {
        expect(
            buildContestSyncPayload({
                date: '2026-12-14',
                platform: '',
                contestId: ' 2050 ',
            })
        ).toEqual({
            date: undefined,
            platform: undefined,
            contestId: '2050',
        });
    });
});
