/**
 * Global fetch interceptor to handle 401 Unauthorized responses
 * This will trigger a logout event that the AuthContext can listen to
 */

// Event to signal that the user has been logged out
export const LOGOUT_EVENT = 'app:unauthorized';

// Store the original fetch
const originalFetch = window.fetch;

// Track if we've already dispatched a logout event to prevent multiple redirects
let logoutEventDispatched = false;

// Reset the logout event flag (useful after successful login)
export function resetLogoutEventFlag() {
    logoutEventDispatched = false;
}

// Helper to check if a URL is an auth endpoint that we should ignore
function isAuthEndpoint(url: string): boolean {
    const authEndpoints = ['/auth/me', '/auth/logout', '/auth/login'];
    return authEndpoints.some(endpoint => url.includes(endpoint));
}

// Helper to check if the current user is a recording bot
function isRecordingBot(): boolean {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('recordingBot') === 'true';
}

// Override the global fetch
window.fetch = async function interceptedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
): Promise<Response> {
    const response = await originalFetch(input, init);

    // Check if the response is 401 Unauthorized
    if (response.status === 401) {
        // Get the URL from the request
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        // Skip if it's the recording bot
        if (isRecordingBot()) {
            return response;
        }

        // Only dispatch the event if it's not an auth endpoint
        // Auth endpoints are expected to return 401 in certain scenarios (e.g., guest users)
        // Don't log or dispatch events for expected 401s on auth endpoints
        if (!isAuthEndpoint(url) && !logoutEventDispatched) {
            logoutEventDispatched = true;
            console.log('[FetchInterceptor] 401 detected on non-auth endpoint, dispatching logout event');
            window.dispatchEvent(new CustomEvent(LOGOUT_EVENT));
        }
        // For auth endpoints, 401 is expected for unauthenticated users - silently return
    }

    return response;
};

// Export the original fetch in case it's needed
export { originalFetch };
