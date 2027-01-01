"use client";

/**
 * Adapted from Watermelon UI "stepper" (MIT, https://ui.watermelon.sh).
 * Added: spinbutton semantics, keyboard control, hold to repeat, lucide icons.
 */

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

const roll = {
  enter: (dir: number) => ({ y: dir * 14, opacity: 0 }),
  rest: { y: 0, opacity: 1 },
  exit: (dir: number) => ({ y: dir * -14, opacity: 0 }),
};

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}

export function Stepper({ label, value, min, max, onChange, disabled }: StepperProps) {
  const id = React.useId();
  // 0 means "typed on the keyboard", which changes instantly.
  const [dir, setDir] = React.useState(0);
  const latest = React.useRef(value);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = React.useRef(false);

  React.useEffect(() => {
    latest.current = value;
  }, [value]);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  /** Returns false at the limit, which also ends a hold. */
  const set = (next: number, direction: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    if (disabled || clamped === latest.current) return false;
    setDir(direction);
    latest.current = clamped;
    onChange(clamped);
    return true;
  };

  const release = () => clearTimeout(timer.current);
  const hold = (step: number, delay: number) => {
    timer.current = setTimeout(() => {
      held.current = true;
      if (set(latest.current + step, step)) hold(step, 90);
    }, delay);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const next = {
      ArrowUp: value + 1,
      ArrowRight: value + 1,
      ArrowDown: value - 1,
      ArrowLeft: value - 1,
      PageUp: value + 5,
      PageDown: value - 5,
      Home: min,
      End: max,
    }[e.key];
    if (next === undefined || disabled) return;
    e.preventDefault();
    set(next, 0);
  };

  const button = (step: 1 | -1, icon: React.ReactNode) => (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      className="size-8 touch-manipulation"
      // The value itself is the keyboard control, so the buttons stay out of the tab order.
      tabIndex={-1}
      aria-label={`${step > 0 ? "Increase" : "Decrease"} ${label.toLowerCase()}`}
      disabled={disabled || (step > 0 ? value >= max : value <= min)}
      onClick={() => {
        // The click that ends a hold must not add one more step.
        if (!held.current) set(latest.current + step, step);
        held.current = false;
      }}
      onPointerDown={() => {
        held.current = false;
        hold(step, 400);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
    >
      {icon}
    </Button>
  );

  return (
    <div className="flex items-center justify-between gap-4">
      <span id={id} className="text-sm">
        {label}
      </span>
      <div className="flex items-center gap-2">
        {button(-1, <Minus />)}
        <div
          role="spinbutton"
          tabIndex={disabled ? -1 : 0}
          aria-labelledby={id}
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-disabled={disabled}
          onKeyDown={onKeyDown}
          className="focus-visible:ring-ring relative size-8 overflow-hidden rounded-md text-sm font-medium tabular-nums outline-none focus-visible:ring-2 aria-disabled:opacity-50"
        >
          <AnimatePresence initial={false} custom={dir}>
            <motion.span
              key={value}
              custom={dir}
              variants={roll}
              initial="enter"
              animate="rest"
              exit="exit"
              transition={{ duration: dir ? 0.16 : 0, ease: [0.23, 1, 0.32, 1] }}
              className="absolute inset-0 flex items-center justify-center"
            >
              {value}
            </motion.span>
          </AnimatePresence>
        </div>
        {button(1, <Plus />)}
      </div>
    </div>
  );
}
