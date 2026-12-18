import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

interface Props {
  /** Change this to replay the transition (route pathname). */
  routeKey: string;
  children: ReactNode;
}

/** Purpose: preserve continuity when the workspace switches pages. Transform/opacity only. */
export function PageTransition({ routeKey, children }: Props) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <>{children}</>;
  }
  return (
    <motion.div
      key={routeKey}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
      className="flex min-h-0 flex-1 flex-col"
    >
      {children}
    </motion.div>
  );
}
