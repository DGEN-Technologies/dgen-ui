/**
 * Error codes and user-facing messages for the in-wallet chat widget.
 *
 * Kept outside the component so the mapping can be unit tested.
 */

export const CHAT_ERROR_MESSAGES = {
  RATE_LIMITED: "Please wait a moment and try again.",
  FORBIDDEN: "Chat is not available on this site right now.",
  AUTH_EXPIRED: "Session expired. Please send your message again.",
  TIMEOUT: "The request is taking longer than usual. Please try again later.",
  INVALID_JSON: "Unexpected response from the server. Please try again later.",
  NETWORK:
    "Unable to reach the server. Please check your connection and try again.",
  SERVER:
    "Our server had a problem processing your request. Please try again in a moment.",
  BAD_REQUEST:
    "There was a problem with this request. Please double check and try again.",
  UNKNOWN:
    "Something unexpected went wrong. Please try asking your question again.",
} as const;

/** The Error message to throw for a non-OK HTTP status from the chat API. */
export function chatErrorCodeForStatus(status: number): string {
  if (status === 401) return "AUTH_EXPIRED";
  if (status === 403) return "FORBIDDEN";
  if (status === 429) return "RATE_LIMITED";
  return `HTTP_${status}`;
}

/** The message to show the user for an error thrown while sending. */
export function chatErrorMessage(err: unknown): string {
  if (err instanceof TypeError) return CHAT_ERROR_MESSAGES.NETWORK;
  if (!(err instanceof Error)) return CHAT_ERROR_MESSAGES.UNKNOWN;
  if (err.name === "AbortError" || err.message === "TIMEOUT") {
    return CHAT_ERROR_MESSAGES.TIMEOUT;
  }
  switch (err.message) {
    case "RATE_LIMITED":
      return CHAT_ERROR_MESSAGES.RATE_LIMITED;
    case "FORBIDDEN":
      return CHAT_ERROR_MESSAGES.FORBIDDEN;
    case "AUTH_EXPIRED":
      return CHAT_ERROR_MESSAGES.AUTH_EXPIRED;
    case "INVALID_JSON":
      return CHAT_ERROR_MESSAGES.INVALID_JSON;
  }
  if (err.message.startsWith("HTTP_5")) return CHAT_ERROR_MESSAGES.SERVER;
  if (err.message.startsWith("HTTP_4")) return CHAT_ERROR_MESSAGES.BAD_REQUEST;
  return CHAT_ERROR_MESSAGES.UNKNOWN;
}
