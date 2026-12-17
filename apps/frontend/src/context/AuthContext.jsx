import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken, } from '../services/api';
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const refreshUser = async () => {
        const token = getStoredToken();
        if (!token) {
            setUser(null);
            setLoading(false);
            return;
        }
        try {
            const res = await apiRequest('/auth/me');
            setUser(res.user);
        }
        catch {
            setStoredToken(null);
            setUser(null);
        }
        finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        void refreshUser();
    }, []);
    const login = async (email, password) => {
        const res = await apiRequest('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
        });
        setStoredToken(res.token);
        setUser(res.user);
    };
    const acceptInvite = async (inviteToken, password, name, enrollmentId) => {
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
        setUser(res.user);
    };
    const logout = async () => {
        try {
            await apiRequest('/auth/logout', { method: 'POST' });
        }
        catch {
            // ignore
        }
        setStoredToken(null);
        setUser(null);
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
