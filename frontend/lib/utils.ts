import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge conditional class names, de-duplicating conflicting Tailwind utilities. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "11 of every 100", without claiming zero when a few slipped through. */
export function perHundred(share: number) {
  const n = Math.round(share * 100);
  if (share <= 0) return "None";
  return n === 0 ? "Fewer than 1 of every 100" : `${n} of every 100`;
}
