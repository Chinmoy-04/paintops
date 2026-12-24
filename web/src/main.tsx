import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import "@xyflow/react/dist/style.css"
import "./index.css"
import { App } from "./App"
import { TooltipProvider } from "@/components/ui/tooltip"

// TanStack Query keeps every API read cached and refetchable in one place.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, retry: 1, refetchOnWindowFocus: false } },
})

const look = new URLSearchParams(window.location.search).get("look")
if (look) document.documentElement.dataset.look = look

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
