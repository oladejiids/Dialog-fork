import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { googleLogout, useGoogleLogin } from '@react-oauth/google';
import axios from 'axios';

type GoogleToken = {
    access_token: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
};

type GoogleProfile = {
    id?: string;
    email?: string;
    verified_email?: boolean;
    name?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
    locale?: string;
    [key: string]: unknown;
} | null;

type AuthContextType = {
    isAuthenticated: boolean;
    loading: boolean;
    error: string | null;
    token: GoogleToken | null;
    profile: GoogleProfile;
    signIn: () => void;
    signOut: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [token, setToken] = useState<GoogleToken | null>(() => {
        try {
            const raw = localStorage.getItem('auth_token');
            return raw ? (JSON.parse(raw) as GoogleToken) : null;
        } catch {
            return null;
        }
    });
    const [profile, setProfile] = useState<GoogleProfile>(() => {
        try {
            const raw = localStorage.getItem('auth_profile');
            return raw ? (JSON.parse(raw) as GoogleProfile) : null;
        } catch {
            return null;
        }
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const login = useGoogleLogin({
        onSuccess: (res) => {
            setError(null);
            setToken(res as unknown as GoogleToken);
        },
        onError: (err) => {
            setError('Google sign-in failed');
            // eslint-disable-next-line no-console
            console.error('Google OAuth Error:', err);
        },
        // flow: 'implicit' // default returns access_token suitable for calling Google APIs
    });

    useEffect(() => {
        const fetchProfile = async () => {
            if (!token?.access_token) return;
            // Only fetch if we don't already have a profile
            if (profile && profile.email) return;
            setLoading(true);
            try {
                const { data } = await axios.get(
                    `https://www.googleapis.com/oauth2/v1/userinfo?alt=json&access_token=${token.access_token}`,
                    {
                        headers: {
                            Authorization: `Bearer ${token.access_token}`,
                            Accept: 'application/json',
                        },
                    }
                );
                setProfile(data as GoogleProfile);
            } catch (e) {
                setError('Failed to load Google profile');
                // eslint-disable-next-line no-console
                console.error(e);
            } finally {
                setLoading(false);
            }
        };
        fetchProfile();
    }, [token?.access_token]);

    // Persist token/profile to localStorage
    useEffect(() => {
        if (token) localStorage.setItem('auth_token', JSON.stringify(token));
        else localStorage.removeItem('auth_token');
    }, [token]);

    useEffect(() => {
        if (profile) localStorage.setItem('auth_profile', JSON.stringify(profile));
        else localStorage.removeItem('auth_profile');
    }, [profile]);

    const signOut = () => {
        try {
            googleLogout();
        } finally {
            setToken(null);
            setProfile(null);
            localStorage.removeItem('auth_token');
            localStorage.removeItem('auth_profile');
        }
    };

    const value = useMemo<AuthContextType>(
        () => ({
            isAuthenticated: !!profile,
            loading,
            error,
            token,
            profile,
            signIn: login,
            signOut,
        }),
        [profile, loading, error, token, login]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
    return ctx;
};
