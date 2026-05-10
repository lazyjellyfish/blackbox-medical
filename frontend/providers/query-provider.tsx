"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useState, type ReactNode } from "react";

/**
 * Provider de React Query para toda la app.
 *
 * Va dentro del árbol de wallet providers en app/layout.tsx, así:
 *
 *   <ConnectionProvider>
 *     <WalletProvider>
 *       <WalletModalProvider>
 *         <QueryProvider>
 *           {children}
 *         </QueryProvider>
 *       </WalletModalProvider>
 *     </WalletProvider>
 *   </ConnectionProvider>
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  // useState evita que el QueryClient se reinstancie en cada render del padre.
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Las cuentas on-chain cambian poco en ventanas cortas; 5s evita
            // martillar el RPC de devnet.
            staleTime: 1000 * 5,
            // No re-fetchear al cambiar de tab (Solana RPC es caro/limitado).
            refetchOnWindowFocus: false,
            // 1 reintento ante errores transitorios de red.
            retry: 1,
          },
          mutations: {
            // Que los errores no exploten el global error boundary; los
            // componentes los manejan por su cuenta vía mutation.error.
            throwOnError: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={client}>
      {children}
      {process.env.NODE_ENV === "development" && (
        <ReactQueryDevtools initialIsOpen={false} />
      )}
    </QueryClientProvider>
  );
}
