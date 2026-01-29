import { toast } from "sonner";

export interface ApiError {
  error?: {
    code?: string;
    message?: string;
  };
  message?: string;
}

export interface ErrorHandlerOptions {
  showToast?: boolean;
  fallbackMessage?: string;
  context?: string;
}

/**
 * Extract error message from various error formats
 */
export function extractErrorMessage(error: unknown): string {
  // Handle API error responses
  if (error && typeof error === "object") {
    const apiError = error as ApiError;

    // Try nested error.message first
    if (apiError.error?.message) {
      return apiError.error.message;
    }

    // Try direct message
    if (apiError.message) {
      return apiError.message;
    }
  }

  // Handle Error instances
  if (error instanceof Error) {
    return error.message;
  }

  // Handle string errors
  if (typeof error === "string") {
    return error;
  }

  // Unknown error format
  return "An unexpected error occurred";
}

/**
 * Handle API errors with consistent formatting and optional toast notifications
 */
export function handleApiError(
  error: unknown,
  options: ErrorHandlerOptions = {}
): string {
  const {
    showToast = true,
    fallbackMessage = "An error occurred",
    context = "",
  } = options;

  const message = extractErrorMessage(error);
  const displayMessage = message || fallbackMessage;
  const fullMessage = context
    ? `${context}: ${displayMessage}`
    : displayMessage;

  if (showToast) {
    toast.error(fullMessage);
  }

  // Log to console for debugging
  console.error("API Error:", {
    context,
    message: displayMessage,
    original: error,
  });

  return fullMessage;
}

/**
 * Handle network/fetch errors
 */
export async function handleFetchError(
  response: Response,
  options: ErrorHandlerOptions = {}
): Promise<string> {
  let errorData: ApiError = {};

  try {
    errorData = await response.json().catch(() => ({}));
  } catch {
    // If JSON parsing fails, use status text
  }

  const message =
    extractErrorMessage(errorData) || response.statusText || "Request failed";

  return handleApiError(
    { error: { message } },
    {
      ...options,
      fallbackMessage: `Request failed: ${response.status}`,
    }
  );
}

/**
 * Parses a failed API response and throws an Error with a meaningful message.
 */
export async function throwApiError(
  response: Response,
  fallback?: string
): Promise<never> {
  let errorData: any = {};
  try {
    const text = await response.text();
    if (text) {
      try {
        errorData = JSON.parse(text);
      } catch {
        errorData = { message: text };
      }
    }
  } catch {
    // Ignore errors reading response body
  }

  let message =
    extractErrorMessage(errorData) ||
    fallback ||
    getStatusMessage(response.status);

  if (message) {
    message = message.charAt(0).toUpperCase() + message.slice(1);
  }

  throw new Error(message);
}

/**
 * Wrapper for async operations with error handling
 */
export async function withErrorHandling<T>(
  operation: () => Promise<T>,
  options: ErrorHandlerOptions = {}
): Promise<T | null> {
  try {
    return await operation();
  } catch (error) {
    handleApiError(error, options);
    return null;
  }
}

/**
 * Format HTTP status codes to user-friendly messages
 */
export function getStatusMessage(status: number): string {
  switch (status) {
    case 400:
      return "Invalid request";
    case 401:
      return "Authentication required";
    case 403:
      return "Access denied";
    case 404:
      return "Not found";
    case 409:
      return "Conflict - resource already exists";
    case 410:
      return "Resource no longer available";
    case 422:
      return "Validation error";
    case 429:
      return "Too many requests - please try again later";
    case 500:
      return "Server error";
    case 503:
      return "Service unavailable";
    default:
      if (status >= 400 && status < 500) {
        return "Client error";
      }
      if (status >= 500) {
        return "Server error";
      }
      return "Request failed";
  }
}
