"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

export function ThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const transitionInProgress = useRef(false);

  // ✅ FIX: Use mountedState to prevent hydration mismatch
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    // Render without theme info during SSR to prevent hydration mismatch
    return <div className="h-10 w-10" />;
  }

  const handleToggle = () => {
    const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
    const root = document.documentElement;
    const button = toggleRef.current;
    const shouldSkipReveal =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse), (max-width: 768px)").matches;

    if (root.hasAttribute("data-theme-reveal") || transitionInProgress.current) {
      return;
    }

    if (
      !button ||
      typeof document.startViewTransition !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      shouldSkipReveal
    ) {
      setTheme(nextTheme);
      return;
    }

    const bounds = button.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2;
    const y = bounds.top + bounds.height / 2;
    const radius = Math.max(
      Math.hypot(x, y),
      Math.hypot(window.innerWidth - x, y),
      Math.hypot(x, window.innerHeight - y),
      Math.hypot(window.innerWidth - x, window.innerHeight - y),
    );

    root.style.setProperty("--theme-reveal-x", `${x}px`);
    root.style.setProperty("--theme-reveal-y", `${y}px`);
    root.style.setProperty("--theme-reveal-radius", `${radius}px`);
    root.dataset.themeReveal = "true";
    transitionInProgress.current = true;

    let disconnectThemeObserver = () => {};
    const cleanup = () => {
      disconnectThemeObserver();
      delete root.dataset.themeReveal;
      root.style.removeProperty("--theme-reveal-x");
      root.style.removeProperty("--theme-reveal-y");
      root.style.removeProperty("--theme-reveal-radius");
      transitionInProgress.current = false;
    };

    const updateTheme = () =>
      new Promise<void>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (root.classList.contains(nextTheme)) {
            observer.disconnect();
            resolve();
          }
        });

        observer.observe(root, {
          attributes: true,
          attributeFilter: ["class"],
        });
        disconnectThemeObserver = () => observer.disconnect();

        try {
          setTheme(nextTheme);
        } catch (error) {
          observer.disconnect();
          reject(error);
          return;
        }

        if (root.classList.contains(nextTheme)) {
          observer.disconnect();
          resolve();
        }
      });

    try {
      const transition = document.startViewTransition(updateTheme);
      void transition.updateCallbackDone.catch((error: unknown) => {
        cleanup();
        console.error("Could not apply the theme during its reveal transition.", error);
        setTheme(nextTheme);
      });
      void transition.ready.catch(cleanup);
      void transition.finished.then(cleanup, cleanup);
    } catch (error) {
      cleanup();
      console.error("Could not start the theme reveal transition.", error);
      setTheme(nextTheme);
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      ref={toggleRef}
      onClick={handleToggle}
      title={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
      className="border-2 border-primary/40 hover:border-primary hover:bg-primary/10 transition-colors duration-200"
    >
      <Sun className="h-5 w-5 rotate-0 scale-100 text-primary transition-all duration-300 dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-5 w-5 rotate-90 scale-0 text-primary transition-all duration-300 dark:rotate-0 dark:scale-100" />
      <span className="sr-only">Toggle theme</span>
    </Button>
  );
}
