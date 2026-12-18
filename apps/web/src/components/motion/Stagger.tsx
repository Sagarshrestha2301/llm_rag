import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

const STEP_MS = 40;

/** Purpose: show that children belong to one entering group. Reduced motion renders statically. */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="shown"
      variants={{
        hidden: {},
        shown: { transition: { staggerChildren: STEP_MS / 1000 } },
      }}
    >
      {children}
    </motion.div>
  );
}

/** Use inside <Stagger> so each item inherits the group's stagger delay. */
export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 8 },
        shown: { opacity: 1, y: 0, transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } },
      }}
    >
      {children}
    </motion.div>
  );
}
