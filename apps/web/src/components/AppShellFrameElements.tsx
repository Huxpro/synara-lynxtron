import type { ReactNode } from "react";

export function AppShellFrameElement({ children }: { readonly children?: ReactNode | undefined }) {
  return <>{children}</>;
}
