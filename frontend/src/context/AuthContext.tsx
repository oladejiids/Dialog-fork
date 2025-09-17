import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

// Minimal user shape we expose to the app
type UserProfile = {
    id?: string;
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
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

    // Helper: try get user from backend (/auth/me) or Hanko SDK
    useEffect(() => {
        const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined;
        let cancelled = false;
        const run = async () => {
            setLoading(true);
            setError(null);
            try {
                // Prefer backend claims if available and cookie is set
                const meResp = await fetch('/api/auth/me', { credentials: 'include' });
                if (meResp.ok) {
                    const me = await meResp.json();
                    if (!cancelled) {
                        setProfile({
                            id: me?.id || me?.subject,
                            email: me?.email,
                            email_verified: me?.email_verified ?? me?.emailVerified,
                            name: me?.name,
                            picture: me?.avatar || me?.picture,
                        });
                    }
                    return;
                }
            } catch {
                // ignore and fallback to Hanko SDK
            }

            // Fallback to Hanko SDK on client
            if (hankoApi) {
                try {
                    const mod = await import('@teamhanko/hanko-elements');
                    const hanko = new mod.Hanko(hankoApi);
                    const user = await hanko.getUser();
                    if (!cancelled && user) {
                        const primary = user.emails?.find((e: any) => e.is_primary);
                        setProfile({
                            id: (user as any).user_id ?? (user as any).id,
                            email: primary?.address || user.emails?.[0]?.address,
                            email_verified: primary?.is_verified,
                            name: typeof (user as any).username === 'string' ? (user as any).username : undefined,
                            picture: undefined,
                        });
                    }
                } catch (e) {
                    // not logged in
                    if (!cancelled) setProfile(null);
                }
            }
            setLoading(false);
        };
        run();
        return () => {
            cancelled = true;
        }
    }, []);

    useEffect(() => {
        if (profile) localStorage.setItem('auth_profile', JSON.stringify(profile));
        else localStorage.removeItem('auth_profile');
    }, [profile]);

    const signOut = async () => {
        try {
            const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined;
            if (hankoApi) {
                const mod = await import('@teamhanko/hanko-elements');
                const hanko = new mod.Hanko(hankoApi);
                await hanko.logout();
            }
        } finally {
            setProfile(null);
            localStorage.removeItem('auth_profile');
            // best-effort: hit backend logout if exists
            fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
            navigate('/login');
        }
    };

    const startSignIn = () => {
        // We render HankoAuth on /login; just navigate there
        navigate('/login');
    };

    const value = useMemo<AuthContextType>(
        () => ({
            isAuthenticated: !!profile,
            loading,
            error,
            profile,
            signIn: startSignIn,
            signOut,
        }),
        [profile, loading, error]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
    return ctx;
};
