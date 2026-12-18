/**
 * Return a normalized http/https URL string, or null if missing or unsafe
 * (rejects javascript:, data:, vbscript:, relative protocol-less tricks, etc.).
 */
export function safeHttpUrl(raw) {
    if (raw == null)
        return null;
    const text = String(raw).trim();
    if (!text)
        return null;
    try {
        const parsed = new URL(text);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.href;
        }
        return null;
    }
    catch {
        return null;
    }
}
