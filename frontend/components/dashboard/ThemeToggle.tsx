"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";

const root = () => document.documentElement;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(root(), { attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function ThemeToggle({ className }: { className?: string }) {
  const dark = React.useSyncExternalStore(
    subscribe,
    () => root().classList.contains("dark"),
    () => true
  );

  const toggle = () => {
    root().classList.toggle("dark", !dark);
    try {
      localStorage.theme = dark ? "light" : "dark";
    } catch {
      // Storage blocked: the choice lasts until reload.
    }
  };

  return (
    <Button variant="outline" size="sm" className={className} onClick={toggle}>
      {dark ? <Sun /> : <Moon />}
      {dark ? "Light" : "Dark"}
      <span className="sr-only">theme</span>
    </Button>
  );
}
