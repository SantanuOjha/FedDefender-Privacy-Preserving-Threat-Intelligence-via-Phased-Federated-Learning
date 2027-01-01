"use client";

/**
 * Adapted from Watermelon UI "run-action-button" (MIT, https://ui.watermelon.sh).
 * The original plays a timed demo; this one shows the run's real progress.
 */

import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";

interface RunButtonProps {
  label: string;
  /** Share of the run finished, from 0 to 1; null when nothing is running. */
  progress: number | null;
  disabled?: boolean;
  onClick: () => void;
}

export function RunButton({ label, progress, disabled, onClick }: RunButtonProps) {
  const running = progress !== null;
  return (
    <Button
      type="button"
      variant={running ? "secondary" : "default"}
      disabled={disabled || running}
      onClick={onClick}
      className="relative h-10 w-full overflow-hidden disabled:opacity-100"
    >
      {running && (
        <span
          aria-hidden
          className="bg-caught/35 absolute inset-0 origin-left transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${progress})` }}
        />
      )}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={label}
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -8, opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="relative tabular-nums"
        >
          {label}
        </motion.span>
      </AnimatePresence>
    </Button>
  );
}
