import type { Instrumentation } from "next";

/**
 * Catches errors that escape Server Components and Route Handlers. Route
 * handlers that translate errors into responses log them explicitly instead.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logError } = await import("./lib/log");
  await logError("request_error", error, {
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    routerKind: context.routerKind,
  });
};
