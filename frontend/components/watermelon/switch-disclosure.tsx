"use client";

/**
 * Adapted from Watermelon UI "switch-disclosure" (MIT, https://ui.watermelon.sh).
 * Added: a real switch button, controlled state and arbitrary content.
 */

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";

import { cn } from "@/lib/utils";

interface SwitchDisclosureProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shown while the switch is on. */
  children: React.ReactNode;
}

export function SwitchDisclosure({ label, checked, onChange, disabled, children }: SwitchDisclosureProps) {
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="focus-visible:ring-ring flex min-h-8 w-full cursor-pointer items-center justify-between gap-4 rounded-md text-left text-sm outline-none focus-visible:ring-2 disabled:cursor-default disabled:opacity-50"
      >
        {label}
        <span
          className={cn(
            "h-6 w-12 shrink-0 rounded-full transition-colors duration-150",
            checked ? "bg-caught" : "bg-input"
          )}
        >
          <span
            className={cn(
              "block size-6 rounded-full border-3 border-transparent bg-clip-padding transition-transform duration-150 ease-out motion-reduce:transition-none",
              checked ? "bg-card translate-x-6" : "bg-white"
            )}
          />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {checked && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
