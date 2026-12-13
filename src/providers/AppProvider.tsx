import type { PropsWithChildren } from "react";

import { AuthProvider } from "@/providers/AuthProvider";
import { QueryProvider } from "@/providers/QueryProvider";
import { SoloSubmissionProvider } from "@/features/game/flow/SoloSubmissionProvider";

export const AppProvider = ({ children }: PropsWithChildren) => (
  <QueryProvider>
    <AuthProvider><SoloSubmissionProvider>{children}</SoloSubmissionProvider></AuthProvider>
  </QueryProvider>
);
