import { MutationCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { retryDelayWithBackoff, shouldRetryQuery } from "./lib/error-handling";
import { reportLovableError } from "./lib/lovable-error-reporting";

export const getRouter = () => {
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        console.error("[MutationError]", mutation.options.mutationKey ?? "unknown", error);
        reportLovableError(error, {
          boundary: "tanstack_mutation_cache",
          mutationKey: JSON.stringify(mutation.options.mutationKey ?? null),
        });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        retry: shouldRetryQuery,
        retryDelay: retryDelayWithBackoff,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 60_000,
  });

  return router;
};
