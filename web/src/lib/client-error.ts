const MAX_MESSAGE_LENGTH = 1000;
const MAX_STACK_LENGTH = 4000;

function digestOf(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("digest" in error)) return undefined;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" ? digest : undefined;
}

/**
 * Reports a client-side rendering error to the server log. The request is
 * fire-and-forget so the error screen stays responsive.
 */
export async function reportClientError(error: unknown, source: string): Promise<void> {
  if (typeof window === "undefined") return;
  const message =
    error instanceof Error && error.message
      ? error.message
      : typeof error === "string"
        ? error
        : "Kesalahan tidak diketahui.";
  try {
    await fetch("/api/log/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      keepalive: true,
      body: JSON.stringify({
        message: message.slice(0, MAX_MESSAGE_LENGTH),
        stack:
          error instanceof Error && error.stack
            ? error.stack.slice(0, MAX_STACK_LENGTH)
            : undefined,
        digest: digestOf(error),
        source,
        path: window.location.pathname,
      }),
    });
  } catch {
    // Never throw from the error screen itself.
  }
}
