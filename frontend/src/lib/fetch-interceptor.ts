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

// Override the global fetch
window.fetch = async function interceptedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
): Promise<Response> {
    try {
        const response = await originalFetch(input, init);

        // Check if the response is 401 Unauthorized
        if (response.status === 401) {
            // Get the URL from the request
            const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

            // Only dispatch the event if it's not an auth endpoint
            // Auth endpoints are expected to return 401 in certain scenarios
            if (!isAuthEndpoint(url) && !logoutEventDispatched) {
                logoutEventDispatched = true;
                console.log('[FetchInterceptor] 401 detected on non-auth endpoint, dispatching logout event');
                window.dispatchEvent(new CustomEvent(LOGOUT_EVENT));
            }
        }

        return response;
    } catch (error) {
        // Re-throw the error to maintain normal error handling
        throw error;
    }
};

// Export the original fetch in case it's needed
export { originalFetch };
