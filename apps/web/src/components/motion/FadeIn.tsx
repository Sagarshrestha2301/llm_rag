import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Milliseconds of extra delay; pairs with Stagger's step output. */
  delay?: number;
  /** Vertical offset in px. Only transform/opacity animate. */
  y?: number;
  className?: string;
}

/** Purpose: spatial continuity on first appearance. Collapses to static under reduced motion. */
export function FadeIn({ children, delay = 0, y = 8, className }: Props) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay, ease: [0.23, 1, 0.32, 1] }}
    >
      {children}
    </motion.div>
  );
}
