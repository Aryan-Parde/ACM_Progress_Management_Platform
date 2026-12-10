import { describe, expect, it } from 'vitest';
import { StatusBadge } from './StatusBadge';
describe('StatusBadge', () => {
    it('renders badge element with status text', () => {
        const el = StatusBadge({ status: 'Verified' });
        expect(el.props.children).toBe('Verified');
        expect(el.props.className).toContain('emerald');
    });
});
