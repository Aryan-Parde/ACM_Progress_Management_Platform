const TOKEN_KEY = 'acm_codehub_token';
const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
    unauthorizedHandler = typeof fn === 'function' ? fn : null;
}
export function getStoredToken() {
    return localStorage.getItem(TOKEN_KEY);
}
export function setStoredToken(token) {
    if (token) {
        localStorage.setItem(TOKEN_KEY, token);
    }
    else {
        localStorage.removeItem(TOKEN_KEY);
    }
}
export async function apiRequest(path, options = {}) {
    const token = getStoredToken();
    const headers = new Headers(options.headers);
    if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
    }
    if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
    });
    if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
            const errBody = (await res.json());
            if (errBody.error) {
                message = errBody.error;
                if (Array.isArray(errBody.details) && errBody.details.length > 0) {
                    const detailText = errBody.details
                        .map((d) => (typeof d === 'string' ? d : d?.msg || ''))
                        .filter(Boolean)
                        .join('; ');
                    if (detailText)
                        message = `${message}: ${detailText}`;
                }
            }
            else if (typeof errBody.detail === 'string') {
                message = errBody.detail;
            }
        }
        catch {
            // ignore
        }
        if (res.status === 401 && unauthorizedHandler && !path.startsWith('/auth/login')) {
            unauthorizedHandler();
        }
        throw new Error(message);
    }
    if (res.status === 204) {
        return null;
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/csv')) {
        return (await res.text());
    }
    const text = await res.text();
    if (!text) {
        return null;
    }
    return JSON.parse(text);
}
