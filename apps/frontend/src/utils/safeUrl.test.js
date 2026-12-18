import { describe, expect, it } from 'vitest';
import { safeHttpUrl } from './safeUrl';
import { extractHandle } from '../components/PlatformHandlesPanel';

describe('safeHttpUrl', () => {
    it('allows http and https URLs', () => {
        expect(safeHttpUrl('https://leetcode.com/problems/two-sum/')).toBe('https://leetcode.com/problems/two-sum/');
        expect(safeHttpUrl('http://example.com/path?a=1')).toBe('http://example.com/path?a=1');
    });

    it('rejects javascript, data, vbscript, relative, and malformed URLs', () => {
        expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
        expect(safeHttpUrl('JAVASCRIPT:alert(1)')).toBeNull();
        expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
        expect(safeHttpUrl('vbscript:msgbox(1)')).toBeNull();
        expect(safeHttpUrl('/relative/path')).toBeNull();
        expect(safeHttpUrl('')).toBeNull();
        expect(safeHttpUrl(null)).toBeNull();
    });
});

describe('extractHandle dot-handle regression', () => {
    it('preserves bare handles containing dots with non-TLD suffixes', () => {
        expect(extractHandle('john.de', 'https://codeforces.com/profile/')).toBe('john.de');
        expect(extractHandle('alex.m', 'https://github.com/')).toBe('alex.m');
    });

    it('still extracts handles from full profile URLs', () => {
        expect(extractHandle('https://leetcode.com/u/alice/', 'https://leetcode.com/u/')).toBe('alice');
        expect(extractHandle('leetcode.com/u/bob', 'https://leetcode.com/u/')).toBe('bob');
    });
});
