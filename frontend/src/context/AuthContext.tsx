import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiUrl } from '@/lib/api';
import { LOGOUT_EVENT, resetLogoutEventFlag } from '@/lib/fetch-interceptor';

// Minimal user shape we expose to the app
type TeamInfo = {
    id: string;
    name: string;
    icon?: string;
    type?: string;
    // Calling user's role within this team (e.g. "owner", "admin", "member").
    // Absent for non-members. Used to gate manager-only UI like the
    // Accountability Dashboard.
    role?: string;
};

// isTeamManager returns true when the calling user can act on team-wide
// management surfaces (Accountability Dashboard, scorecards, registers).
// Mirrors the backend's requireTeamOwnerOrAdmin gate plus superadmin bypass.
export const isTeamManager = (profile: UserProfile): boolean => {
    if (!profile) return false;
    if (profile.isSuperAdmin) return true;
    const role = profile.team?.role?.toLowerCase().trim();
    return role === "owner" || role === "admin";
};

type UserProfile = {
    id: string;
    email: string;
    name: string;
    displayName: string;
    avatarUrl?: string;
    picture?: string;
    emailVerified?: boolean;
    team: TeamInfo | null;
    lastSyncedAt: number;
    isSuperAdmin?: boolean;
} | null;

type StoredProfileEnvelope = {
    version: number;
    cachedAt: number;
    profile: NonNullable<UserProfile>;
};

const PROFILE_STORAGE_KEY = 'auth_profile_v2';
const LEGACY_PROFILE_KEY = 'auth_profile';
const PROFILE_STORAGE_VERSION = 2;

const loadProfileFromStorage = (): UserProfile => {
    if (typeof window === 'undefined') return null;
    const readEnvelope = (raw: string | null): UserProfile => {
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw) as StoredProfileEnvelope | NonNullable<UserProfile>;
            if (parsed && typeof parsed === 'object' && 'profile' in parsed && parsed.profile) {
                return parsed.profile as NonNullable<UserProfile>;
            }
            return parsed as NonNullable<UserProfile>;
        } catch {
            return null;
        }
    };

    const envelope = readEnvelope(localStorage.getItem(PROFILE_STORAGE_KEY));
    if (envelope) {
        return envelope;
    }
    const legacy = readEnvelope(localStorage.getItem(LEGACY_PROFILE_KEY));
    if (legacy) {
        // Promote legacy payload to new envelope structure
        localStorage.removeItem(LEGACY_PROFILE_KEY);
        localStorage.setItem(
            PROFILE_STORAGE_KEY,
            JSON.stringify({ version: PROFILE_STORAGE_VERSION, cachedAt: Date.now(), profile: legacy })
        );
        return legacy;
    }
    return null;
};

const mapApiResponseToProfile = (payload: Record<string, unknown>): NonNullable<UserProfile> => {
    const idCandidate = String(payload?.id ?? payload?.subject ?? '').trim();
    const emailCandidate = String(payload?.email ?? '').trim();
    const email = emailCandidate || 'user@example.com';
    const emailVerified = Boolean(payload?.emailVerified ?? payload?.email_verified ?? false);
    const rawName = String(payload?.name ?? payload?.fullName ?? '').trim();
    const fallbackName = email ? email.split('@')[0] : 'User';
    const name = rawName || fallbackName;
    const avatarCandidate =
        (typeof payload?.avatarUrl === 'string' && payload.avatarUrl) ||
        (typeof payload?.avatar === 'string' && payload.avatar) ||
        (typeof payload?.picture === 'string' && payload.picture) ||
        undefined;
    const teamPayload = payload?.team;
    const team = (typeof teamPayload === 'object' && teamPayload !== null ? (teamPayload as TeamInfo) : null) ?? null;

    const id = idCandidate || (team?.id ? `${team.id}:${email}` : email || 'anonymous-user');

    // Check if user is super admin via environment variable
    const superAdminId = import.meta.env.VITE_SUPER_ADMIN_USER_ID as string | undefined;
    const isSuperAdmin = Boolean(superAdminId && id === superAdminId);

    return {
        id,
        email,
        name,
        displayName: rawName || name,
        avatarUrl: avatarCandidate,
        picture: avatarCandidate,
        emailVerified,
        team,
        lastSyncedAt: Date.now(),
        isSuperAdmin,
    };
};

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
    const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined;
    const [profile, setProfile] = useState<UserProfile>(() => loadProfileFromStorage());
    const [loading, setLoading] = useState(() => !loadProfileFromStorage());
    const [error, setError] = useState<string | null>(null);
    const skipInitialLoadingRef = useRef(profile !== null);

    const persistProfile = useCallback((next: UserProfile) => {
        if (typeof window === 'undefined') return;
        if (next) {
            const envelope: StoredProfileEnvelope = {
                version: PROFILE_STORAGE_VERSION,
                cachedAt: Date.now(),
                profile: next,
            };
            localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(envelope));
        } else {
            localStorage.removeItem(PROFILE_STORAGE_KEY);
        }
        localStorage.removeItem(LEGACY_PROFILE_KEY);
    }, []);

    const refreshProfile = useCallback(
        async ({ skipLoading }: { skipLoading?: boolean } = {}) => {
            if (!skipLoading) {
                setLoading(true);
            }
            setError(null);
            try {
                const meResp = await fetch(apiUrl('auth/me'), { credentials: 'include' });
                if (meResp.ok) {
                    const me = (await meResp.json()) as Record<string, unknown>;
                    const mapped = mapApiResponseToProfile(me);
                    setProfile(mapped);
                    persistProfile(mapped);
                    setLoading(false);
                    return true;
                }
                if (meResp.status === 401) {
                    // 401 is expected for unauthenticated users (guests) - not an error
                    setProfile(null);
                    persistProfile(null);
                    setLoading(false);
                    return false;
                }
                setLoading(false);
                return false;
            } catch (err) {
                // Only set error for actual network failures, not expected 401s
                if (!skipLoading && !(err instanceof Error && err.message.includes('401'))) {
                    setError(err instanceof Error ? err.message : 'Failed to load profile');
                }
                setLoading(false);
                return false;
            }
        },
        [persistProfile]
    );

    // Helper: refresh user from backend (/auth/me) or Hanko SDK, and subscribe to session events
    useEffect(() => {
        const initialSkip = skipInitialLoadingRef.current;
        skipInitialLoadingRef.current = false;
        refreshProfile({ skipLoading: initialSkip });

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
                    persistProfile(null);
                });
            } catch {
                // ignore
            }
        })();

        return () => {
            offCreated?.();
            offTerminated?.();
        };
    }, [hankoApi, refreshProfile, persistProfile]);

    useEffect(() => {
        persistProfile(profile);

        // Reset the logout event flag when user successfully logs in
        if (profile) {
            resetLogoutEventFlag();
        }
    }, [profile, persistProfile]);

    // Listen for unauthorized events from fetch interceptor
    useEffect(() => {
        const handleUnauthorized = () => {
            console.log('[AuthContext] Unauthorized event detected, logging out user');
            setProfile(null);
            persistProfile(null);
            // Redirect to login page
            navigate('/login', { replace: true });
        };

        window.addEventListener(LOGOUT_EVENT, handleUnauthorized);

        return () => {
            window.removeEventListener(LOGOUT_EVENT, handleUnauthorized);
        };
    }, [navigate, persistProfile]);

    const signOut = useCallback(async () => {
        // 1) Call backend API logout first
        try {
            await fetch(apiUrl('auth/logout'), {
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
        persistProfile(null);
        navigate('/');
    }, [navigate, persistProfile]);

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
