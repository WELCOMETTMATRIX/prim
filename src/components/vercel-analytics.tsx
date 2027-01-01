import { Analytics } from "@vercel/analytics/react";
import { useRouterState } from "@tanstack/react-router";

/**
 * Web Analytics page views for every route change. The matched route pattern
 * (e.g. /tokens/$id) is sent as `route` so parameterised pages group together
 * instead of producing one row per token, while `path` keeps the real URL.
 */
export function VercelAnalytics() {
  const route = useRouterState({
    select: (state) => {
      const routeId = state.matches[state.matches.length - 1]?.routeId;
      return routeId && routeId !== "__root__" ? routeId : state.location.pathname;
    },
  });
  const path = useRouterState({ select: (state) => state.location.pathname });

  return <Analytics route={route} path={path} />;
}
