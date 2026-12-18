import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken, setUnauthorizedHandler, } from '../services/api';
const AuthContext = createContext(null);
function mergeAuthUser(res) {
    if (!res?.user)
        return null;
    const merged = { ...res.user };
    if (res.isMainAdmin !== undefined)
        merged.isMainAdmin = res.isMainAdmin;
    if (res.needsEmail !== undefined)
        merged.needsEmail = res.needsEmail;
    if (res.needsEnrollmentId !== undefined)
        merged.needsEnrollmentId = res.needsEnrollmentId;
    return merged;
}
export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const authGenRef = useRef(0);
    const refreshUser = async () => {
        const gen = ++authGenRef.current;
        const token = getStoredToken();
        if (!token) {
            if (authGenRef.current === gen) {
                setUser(null);
                setLoading(false);
            }
            return;
        }
        try {
            const res = await apiRequest('/auth/me');
            if (authGenRef.current === gen && getStoredToken() === token) {
                setUser(mergeAuthUser(res));
            }
        }
        catch {
            if (authGenRef.current === gen && getStoredToken() === token) {
                setStoredToken(null);
                setUser(null);
            }
        }
        finally {
            if (authGenRef.current === gen) {
                setLoading(false);
            }
        }
    };
    useEffect(() => {
        setUnauthorizedHandler(() => {
            authGenRef.current += 1;
            setStoredToken(null);
            setUser(null);
            setLoading(false);
        });
        void refreshUser();
        return () => setUnauthorizedHandler(null);
    }, []);
    const login = async (email, password) => {
        authGenRef.current += 1;
        const res = await apiRequest('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
        });
        setStoredToken(res.token);
        setUser(mergeAuthUser(res));
        setLoading(false);
    };
    const acceptInvite = async (inviteToken, password, name, enrollmentId) => {
        authGenRef.current += 1;
        const res = await apiRequest('/auth/register-invite', {
            method: 'POST',
            body: JSON.stringify({
                inviteToken,
                password,
                name,
                ...(enrollmentId ? { enrollmentId } : {}),
            }),
        });
        setStoredToken(res.token);
        setUser(mergeAuthUser(res));
        setLoading(false);
    };
    const logout = async () => {
        authGenRef.current += 1;
        const prevToken = getStoredToken();
        setStoredToken(null);
        setUser(null);
        if (prevToken) {
            try {
                await apiRequest('/auth/logout', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${prevToken}` },
                });
            }
            catch {
                // ignore
            }
        }
    };
    return (<AuthContext.Provider value={{ user, loading, login, acceptInvite, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>);
}
export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx)
        throw new Error('useAuth must be used inside AuthProvider');
    return ctx;
}
