"use client";

import { Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function LostAndFoundFilters() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const appliedSearch = searchParams.get("search") || "";
  const [search, setSearch] = useState(appliedSearch);
  const searchParamsRef = useRef(searchParams);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextDebounceRef = useRef(false);

  useEffect(() => {
    setSearch(appliedSearch);
  }, [appliedSearch]);

  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  const updateFilter = (key: "status" | "category", value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === "all") {
      params.delete(key);
    } else {
      params.set(key, value);
    }
    params.delete("page");
    const query = params.toString();
    startTransition(() => {
      router.push(query ? `/lost-and-found?${query}` : "/lost-and-found");
    });
  };

  const handleSearch = useCallback(() => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }

    const params = new URLSearchParams(searchParamsRef.current.toString());
    if (search) {
      params.set("search", search);
    } else {
      params.delete("search");
    }
    params.delete("page");
    const query = params.toString();
    startTransition(() => {
      router.push(query ? `/lost-and-found?${query}` : "/lost-and-found");
    });
  }, [router, search, startTransition]);

  useEffect(() => {
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }
    if (search === appliedSearch) return;

    searchTimeoutRef.current = setTimeout(handleSearch, 350);
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }
    };
  }, [search, appliedSearch, handleSearch]);

  const clearFilters = () => {
    skipNextDebounceRef.current = search !== "" || appliedSearch !== "";
    setSearch("");
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
    startTransition(() => {
      router.push("/lost-and-found");
    });
  };

  const hasFilters =
    Boolean(search || appliedSearch) ||
    ["status", "category"].some((key) => {
      const value = searchParams.get(key);
      return Boolean(value && value !== "all");
    });

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      <div className="relative min-w-[12rem] flex-[1_1_18rem]">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Search items"
          placeholder="Search items..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && handleSearch()}
          className="h-10 bg-background pl-9"
        />
      </div>
      <div className="min-w-[7.5rem] flex-[1_1_7.5rem] sm:w-36 sm:flex-none">
        <Select
          value={searchParams.get("status") || "all"}
          onValueChange={(value) => updateFilter("status", value)}
        >
          <SelectTrigger
            aria-label="Status"
            className="h-10 data-[size=default]:h-10 w-full bg-background"
          >
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="lost">Lost</SelectItem>
            <SelectItem value="found">Found</SelectItem>
            <SelectItem value="claimed">Claimed</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="min-w-[7.5rem] flex-[1_1_7.5rem] sm:w-36 sm:flex-none">
        <Select
          value={searchParams.get("category") || "all"}
          onValueChange={(value) => updateFilter("category", value)}
        >
          <SelectTrigger
            aria-label="Category"
            className="h-10 data-[size=default]:h-10 w-full bg-background"
          >
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            <SelectItem value="wallet">Wallet</SelectItem>
            <SelectItem value="keys">Keys</SelectItem>
            <SelectItem value="phone">Phone</SelectItem>
            <SelectItem value="laptop">Laptop</SelectItem>
            <SelectItem value="accessories">Accessories</SelectItem>
            <SelectItem value="other">Other</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {hasFilters && (
        <Button
          variant="ghost"
          onClick={clearFilters}
          disabled={isPending}
          className="h-10 shrink-0 gap-2 px-2"
        >
          <X className="h-4 w-4" />
          Clear
        </Button>
      )}
    </div>
  );
}
