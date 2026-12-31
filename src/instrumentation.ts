import type { Instrumentation } from "next";
import { isAnalyticsEnabled } from "@/lib/analytics/config";

/**
 * Server errors (Server Components, Route Handlers, Server Actions, the proxy).
 *   - Public site: to PostHog error tracking, with the path and the visitor's PostHog id.
 *   - Back office (admin host, /admin routes): its screens and errors deal with customers' personal data, so only the
 *     route pattern and the error's name and code go out (src/lib/ops/report-failure.ts), to PostHog and, at
 *     most once an hour, to the Telegram group. Never the message, the stack, the address, the headers or who was signed in.
 * Nothing is loaded or sent while neither is configured. Next.js awaits this function.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const host = request.headers["host"];
  if ((typeof host === "string" && host.startsWith("admin.")) || context.routePath.startsWith("/admin")) {
    // Everything here runs on Node.js; the condition keeps the outbox's drain (sharp, fonts) out of the edge bundle that
    // Next.js also builds from this file.
    if (process.env.NEXT_RUNTIME === "nodejs") {
      const { reportAdminError } = await import("@/lib/ops/report-failure");
      await reportAdminError(error, context.routePath);
    }
    return;
  }

  if (!isAnalyticsEnabled) return;
  const { captureServerError } = await import("@/lib/analytics/server");
  await captureServerError(error, request, context);
};
