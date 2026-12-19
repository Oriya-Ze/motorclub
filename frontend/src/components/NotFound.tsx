import type { ReactNode } from "react";

/** The page does not exist, or is not open to this viewer. The message is the page's heading. */
export default function NotFound({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="space-y-4 px-4 py-16 text-center">
      <h1 className="text-lg font-bold text-muted-foreground">{message}</h1>
      {children}
    </div>
  );
}
