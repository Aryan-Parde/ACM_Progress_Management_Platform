const TOKEN_KEY = 'acm_codehub_token';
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
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`/api${path}`, {
        ...options,
        headers,
    });
    if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
            const errBody = (await res.json());
            if (errBody.error)
                message = errBody.error;
            else if (typeof errBody.detail === 'string')
                message = errBody.detail;
        }
        catch {
            // ignore
        }
        throw new Error(message);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/csv')) {
        return (await res.text());
    }
    return (await res.json());
}
