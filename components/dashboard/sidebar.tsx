"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import Image from "next/image";
import {
  LayoutDashboard,
  FileText,
  CheckSquare,
  User,
  LogOut,
  ShieldCheck,
  MessageSquare,
  Search,
  ChevronRight,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useEffect, useRef, useCallback } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { fetchWithCSRF } from "@/lib/csrf";

const MOBILE_TOGGLE_POSITION_KEY = "campusconnect:sidebar-toggle-position";

type MobileTogglePosition = {
  left: number;
  top: number;
};

type MobileToggleDrag = MobileTogglePosition & {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
};

const navigation = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Resources", href: "/resources", icon: FileText },
  { name: "Assignments", href: "/assignments", icon: CheckSquare },
  { name: "Lost & Found", href: "/lost-and-found", icon: Search },
  { name: "Feedback", href: "/feedback", icon: MessageSquare },
  { name: "Profile", href: "/profile", icon: User },
];

const adminNavigation = [
  { name: "Admin Panel", href: "/admin", icon: ShieldCheck },
];

interface SidebarProps {
  profile: Profile | null;
  isPreview?: boolean;
}

export function Sidebar({ profile, isPreview = false }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [mobileTogglePosition, setMobileTogglePosition] =
    useState<MobileTogglePosition | null>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobileToggleDragRef = useRef<MobileToggleDrag | null>(null);
  const suppressToggleClickRef = useRef(false);

  const clampMobileTogglePosition = useCallback(
    (left: number, top: number): MobileTogglePosition => {
      const button = mobileToggleRef.current;
      const maxLeft = Math.max(0, window.innerWidth - (button?.offsetWidth || 40));
      const maxTop = Math.max(0, window.innerHeight - (button?.offsetHeight || 40));

      return {
        left: Math.min(Math.max(0, left), maxLeft),
        top: Math.min(Math.max(0, top), maxTop),
      };
    },
    [],
  );

  const persistMobileTogglePosition = useCallback(
    (position: MobileTogglePosition) => {
      setMobileTogglePosition(position);
      try {
        window.localStorage.setItem(
          MOBILE_TOGGLE_POSITION_KEY,
          JSON.stringify(position),
        );
      } catch (error) {
        console.error("Could not save the mobile sidebar toggle position.", error);
      }
    },
    [],
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const button = mobileToggleRef.current;
    if (!button) return;

    let restoredPosition: MobileTogglePosition | null = null;
    try {
      const storedPosition = window.localStorage.getItem(
        MOBILE_TOGGLE_POSITION_KEY,
      );
      if (storedPosition) {
        const parsedPosition = JSON.parse(storedPosition) as {
          left?: unknown;
          top?: unknown;
        };
        if (
          typeof parsedPosition.left === "number" &&
          Number.isFinite(parsedPosition.left) &&
          typeof parsedPosition.top === "number" &&
          Number.isFinite(parsedPosition.top)
        ) {
          restoredPosition = {
            left: parsedPosition.left,
            top: parsedPosition.top,
          };
        }
      }
    } catch (error) {
      console.error("Could not restore the mobile sidebar toggle position.", error);
    }

    const initialPosition = restoredPosition || {
      left: 8,
      top: window.innerHeight - button.offsetHeight - 24,
    };
    setMobileTogglePosition(
      clampMobileTogglePosition(initialPosition.left, initialPosition.top),
    );

    const handleResize = () => {
      setMobileTogglePosition((position) =>
        position
          ? clampMobileTogglePosition(position.left, position.top)
          : position,
      );
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [clampMobileTogglePosition, mounted]);

  const handleMobileTogglePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    mobileToggleDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: bounds.left,
      top: bounds.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleMobileTogglePointerMove = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const drag = mobileToggleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 6) return;

    drag.moved = true;
    setMobileTogglePosition(
      clampMobileTogglePosition(drag.left + deltaX, drag.top + deltaY),
    );
  };

  const handleMobileTogglePointerUp = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const drag = mobileToggleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    const didMove = drag.moved || Math.hypot(deltaX, deltaY) >= 6;
    mobileToggleDragRef.current = null;

    if (didMove) {
      suppressToggleClickRef.current = true;
      persistMobileTogglePosition(
        clampMobileTogglePosition(drag.left + deltaX, drag.top + deltaY),
      );
      window.setTimeout(() => {
        suppressToggleClickRef.current = false;
      }, 0);
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSignOut = async () => {
    if (isPreview) {
      try {
        const response = await fetchWithCSRF("/api/preview/exit", {
          method: "POST",
        });
        const result = await response.json();
        if (!response.ok) throw new Error("Could not exit preview mode.");
        window.location.assign(result.destination || "/auth/login");
      } catch {
        router.push("/auth/login");
      }
      return;
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/");
  };

  const isAdmin = profile?.role === "admin" || profile?.role === "moderator";
  const isAdminUser = profile?.role === "admin";

  // ✅ FIX: Prevent rendering until mounted to avoid hydration issues
  if (!mounted) {
    return (
      <aside className="hidden md:fixed md:inset-y-0 md:left-0 md:z-40 md:flex md:w-16 md:flex-col md:border-r-2 md:border-sidebar-border md:bg-sidebar">
        <div className="h-16 border-b border-sidebar-border" />
      </aside>
    );
  }

  const SidebarContent = ({ collapsed = false }: { collapsed?: boolean }) => (
    <div className="flex h-full flex-col">
      {/* Logo */}
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border/50 px-4 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {/* ✅ PERFORMANCE: Fixed dimensions prevent CLS */}
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl aspect-square">
            <Image
              src="/icon.svg"
              alt=""
              width={36}
              height={36}
              className="object-contain w-full h-full rounded-xl"
              priority // ✅ LCP optimization - prioritize logo image
            />
          </div>
          {!collapsed && (
            <span className="font-bold text-sidebar-foreground truncate text-lg">
              CampusConnect
            </span>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-2 p-4">
        {navigation.map((item, index) => {
          const isActive =
            pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.name}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-all duration-200 hover:scale-105",
                isActive
                  ? "bg-sidebar-accent text-sidebar-primary shadow-lg"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                collapsed && "justify-center",
              )}
              style={{
                animation: mobileOpen
                  ? `slideIn 0.3s ease-out ${index * 0.05}s backwards`
                  : undefined,
              }}
              title={collapsed ? item.name : undefined}
            >
              <item.icon className="h-5 w-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.name}</span>}
            </Link>
          );
        })}

        {isAdmin && (
          <>
            <div className="my-2 border-t border-sidebar-border" />
            {adminNavigation.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-sidebar-accent text-sidebar-primary"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                    collapsed && "justify-center",
                  )}
                  title={collapsed ? item.name : undefined}
                >
                  <item.icon className="h-5 w-5 shrink-0" />
                  {!collapsed && <span className="truncate">{item.name}</span>}
                </Link>
              );
            })}
            {isAdminUser && (
              <Link
                href="/admin/maintenance"
                prefetch={false}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  pathname === "/admin/maintenance"
                    ? "bg-sidebar-accent text-sidebar-primary"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                  collapsed && "justify-center",
                )}
                title={collapsed ? "Maintenance History" : undefined}
              >
                <History className="h-5 w-5 shrink-0" />
                {!collapsed && (
                  <span className="truncate">Maintenance History</span>
                )}
              </Link>
            )}
          </>
        )}
      </nav>

      {/* User section */}
      <div className="border-t border-sidebar-border p-3">
        {!collapsed && (
          <div className="mb-3 flex items-center gap-3 rounded-lg bg-sidebar-accent px-3 py-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">
              {profile?.name?.charAt(0).toUpperCase() || "U"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="truncate text-sm font-semibold text-sidebar-foreground">
                {profile?.name || "User"}
              </p>
              <p className="truncate text-xs text-sidebar-primary">
                {profile?.branch} - Sem {profile?.semester}
              </p>
            </div>
          </div>
        )}
        <Button
          variant="ghost"
          className={cn(
            "w-full justify-start gap-3 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors",
            collapsed && "justify-center px-2",
          )}
          onClick={handleSignOut}
          title={collapsed ? (isPreview ? "Exit preview" : "Sign out") : undefined}
        >
          <LogOut className="h-5 w-5 shrink-0" />
          {!collapsed && (isPreview ? "Exit preview" : "Sign out")}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <style>{`
        @keyframes slideIn {
          from {
            opacity: 0;
            transform: translateX(-20px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
      `}</style>

      {/* Mobile toggle - Fixed and draggable with a chevron arrow */}
      <Button
        variant="ghost"
        size="icon"
        ref={mobileToggleRef}
        className="fixed z-50 touch-none select-none cursor-grab active:cursor-grabbing rounded-xl bg-background/95 hover:bg-accent border-2 border-border/50 shadow-lg md:hidden transition-[background-color,box-shadow] backdrop-blur-sm hover:shadow-xl"
        style={{
          left: mobileTogglePosition?.left ?? 8,
          top: mobileTogglePosition?.top,
          bottom: mobileTogglePosition ? undefined : 24,
        }}
        onPointerDown={handleMobileTogglePointerDown}
        onPointerMove={handleMobileTogglePointerMove}
        onPointerUp={handleMobileTogglePointerUp}
        onPointerCancel={handleMobileTogglePointerUp}
        onClick={() => {
          if (suppressToggleClickRef.current) {
            suppressToggleClickRef.current = false;
            return;
          }
          setMobileOpen((open) => !open);
        }}
        aria-label={mobileOpen ? "Close menu" : "Open menu"}
        title={mobileOpen ? "Close menu" : "Drag to move, or tap to open menu"}
      >
        <ChevronRight
          className={`h-5 w-5 transition-transform duration-300 ${
            mobileOpen ? "rotate-90" : ""
          }`}
        />
      </Button>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-md md:hidden transition-opacity duration-300 animate-in fade-in"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile sidebar - Samsung style */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-72 transform border-r border-white bg-sidebar transition-all duration-300 md:hidden rounded-r-md shadow-2xl",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <SidebarContent />
      </aside>

      {/* Desktop sidebar with collapse toggle */}
      <aside
        className={cn(
          "hidden md:fixed md:inset-y-0 md:left-0 md:z-40 md:flex md:flex-col md:border-r-2 md:border-sidebar-border md:bg-sidebar md:transition-all md:duration-300",
          isHovered ? "md:w-64" : "md:w-16",
        )}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <SidebarContent collapsed={!isHovered} />
      </aside>
    </>
  );
}
