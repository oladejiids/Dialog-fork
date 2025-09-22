import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

// Minimal user shape we expose to the app
type TeamInfo = {
    id: string;
    name: string;
    icon?: string;
    type?: string;
};

type UserProfile = {
    id?: string;
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
    team?: TeamInfo | null;
} | null;

type AuthContextType = {
    isAuthenticated: boolean;
    loading: boolean;
    error: string | null;
    profile: UserProfile;
    signIn: () => void;
    signOut: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const navigate = useNavigate();
    const [profile, setProfile] = useState<UserProfile>(() => {
        try {
            const raw = localStorage.getItem('auth_profile');
            return raw ? (JSON.parse(raw) as UserProfile) : null;
        } catch {
            return null;
        }
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Helper: refresh user from backend (/auth/me) or Hanko SDK, and subscribe to session events
    useEffect(() => {
    const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined;
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/';
        let cancelled = false;

    const refreshProfile = async () => {
            setLoading(true);
            setError(null);
            try {
        const meResp = await fetch(new URL('auth/me', apiBase).toString(), { credentials: 'include' });
                if (meResp.ok) {
                    const me = await meResp.json();
                    if (!cancelled) {
                        setProfile({
                            id: me?.id || me?.subject,
                            email: me?.email,
                            email_verified: me?.email_verified ?? me?.emailVerified,
                            name: me?.name,
                            picture: me?.avatar || me?.picture,
                            team: me?.team ?? null,
                        });
                        setLoading(false);
                    }
                    return true;
                }
            } catch {
                // ignore and fallback to Hanko SDK
            }

            if (!cancelled) {
                setProfile(null);
                setLoading(false);
            }
            return false;
        };

        // Initial load
        refreshProfile();

        // Subscribe to Hanko session events so we refresh immediately after login/logout
        let offCreated: (() => void) | undefined;
        let offTerminated: (() => void) | undefined;
        (async () => {
            if (!hankoApi) return;
            try {
                const mod = await import('@teamhanko/hanko-elements');
                const HankoClass = (mod as unknown as { Hanko: new (api: string) => { onSessionCreated: (callback: () => void) => () => void; onSessionTerminated: (callback: () => void) => () => void } }).Hanko
                const hanko = new HankoClass(hankoApi);
                offCreated = hanko.onSessionCreated(() => {
                    refreshProfile();
                });
                offTerminated = hanko.onSessionTerminated(() => {
                    setProfile(null);
                });
            } catch {
                // ignore
            }
        })();

        return () => {
            cancelled = true;
            offCreated?.();
            offTerminated?.();
        };
    }, []);

    useEffect(() => {
        if (profile) localStorage.setItem('auth_profile', JSON.stringify(profile));
        else localStorage.removeItem('auth_profile');
    }, [profile]);

    const signOut = useCallback(async () => {
        // 1) Call backend API logout first
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/';
        try {
            await fetch(new URL('auth/logout', apiBase).toString(), {
                method: 'POST',
                credentials: 'include',
            });
        } catch {
            // ignore network/API errors and continue
        }

        // 2) Then log out from Hanko
        try {
            const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined;
            if (hankoApi) {
                const mod = await import('@teamhanko/hanko-elements');
                const HankoClass = (mod as unknown as { Hanko: new (api: string) => { logout: () => Promise<void> } }).Hanko
                const hanko = new HankoClass(hankoApi);
                await hanko.logout();
            }
        } catch {
            // ignore Hanko errors and continue
        }

        // 3) Clear local state and navigate home
        setProfile(null);
        localStorage.removeItem('auth_profile');
        navigate('/');
    }, [navigate]);

    const startSignIn = useCallback(() => {
        // We render HankoAuth on /login; just navigate there
        navigate('/login');
    }, [navigate]);

    const value = useMemo<AuthContextType>(
        () => ({
            isAuthenticated: !!profile,
            loading,
            error,
            profile,
            signIn: startSignIn,
            signOut,
        }),
        [profile, loading, error, startSignIn, signOut]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
    return ctx;
};
