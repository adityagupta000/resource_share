"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Tabs } from "@/components/ui/tabs";
import { isAdminTab, type AdminTab } from "@/lib/admin-tabs";

export function AdminTabs({
  value,
  children,
}: {
  value: AdminTab;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const handleValueChange = (nextValue: string) => {
    if (!isAdminTab(nextValue) || nextValue === value) {
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    params.delete("cursor");
    params.delete("q");
    if (nextValue === "users") {
      params.delete("tab");
    } else {
      params.set("tab", nextValue);
    }
    const queryString = params.toString();
    router.push(queryString ? `${pathname}?${queryString}` : pathname, {
      scroll: false,
    });
  };

  return (
    <Tabs
      value={value}
      onValueChange={handleValueChange}
      className="space-y-6"
    >
      {children}
    </Tabs>
  );
}
