"use client";

/**
 * Adapted from Watermelon UI "continuous-tabs" (MIT, https://ui.watermelon.sh).
 * Added: native radio inputs, so arrow keys and screen readers work.
 */

import * as React from "react";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
  className?: string;
}

export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
  className,
}: SegmentedProps<T>) {
  const id = React.useId();
  return (
    <fieldset
      disabled={disabled}
      className={cn("bg-muted flex min-w-0 flex-wrap rounded-md disabled:opacity-50", className)}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className="has-focus-visible:ring-ring relative flex h-8 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-sm font-medium whitespace-nowrap has-disabled:cursor-default has-focus-visible:ring-2 sm:px-4"
        >
          <input
            type="radio"
            name={id}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            className="sr-only"
          />
          {o.value === value && (
            <motion.span
              layoutId={id}
              transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
              className="bg-primary absolute inset-0 rounded-md"
            />
          )}
          <span
            className={cn(
              "relative transition-colors duration-150",
              o.value === value ? "text-primary-foreground" : "text-muted-foreground"
            )}
          >
            {o.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
