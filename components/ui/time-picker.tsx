"use client";

import * as React from "react";
import { Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type TimePickerProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
};

function parseTime(value: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return { hour: 0, minute: 0 };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return { hour: 0, minute: 0 };
  return { hour, minute };
}

const padTime = (value: number) => String(value).padStart(2, "0");

export function TimePicker({
  id,
  value,
  onChange,
  className,
  disabled = false,
}: TimePickerProps) {
  const generatedId = React.useId();
  const pickerId = id ?? generatedId;
  const [open, setOpen] = React.useState(false);
  const hourListRef = React.useRef<HTMLDivElement>(null);
  const minuteListRef = React.useRef<HTMLDivElement>(null);
  const { hour, minute } = parseTime(value);

  React.useEffect(() => {
    if (!open) return;
    if (hourListRef.current) hourListRef.current.scrollTop = hour * 36;
    if (minuteListRef.current) minuteListRef.current.scrollTop = minute * 36;
  }, [hour, minute, open]);

  const setTime = (nextHour: number, nextMinute: number) => {
    onChange(`${padTime(nextHour)}:${padTime(nextMinute)}`);
  };

  const handleListKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>,
    kind: "hour" | "minute",
  ) => {
    const max = kind === "hour" ? 23 : 59;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current = kind === "hour" ? hour : minute;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? max
          : Math.min(max, Math.max(0, current + (event.key === "ArrowDown" ? 1 : -1)));
    if (kind === "hour") setTime(next, minute);
    else setTime(hour, next);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={pickerId}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-haspopup="dialog"
          className={cn(
            "h-9 w-full min-w-0 justify-between bg-background px-3 text-left font-normal",
            !value && "text-muted-foreground",
            className,
          )}
        >
          <span>{value || "Select time"}</span>
          <Clock3 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        className="w-[min(16rem,calc(100vw-2rem))] p-3"
      >
        <div className="grid grid-cols-2 gap-3">
          {(["hour", "minute"] as const).map((kind) => {
            const count = kind === "hour" ? 24 : 60;
            const selected = kind === "hour" ? hour : minute;
            const listRef = kind === "hour" ? hourListRef : minuteListRef;
            const label = kind === "hour" ? "Hours" : "Minutes";
            return (
              <section key={kind} className="min-w-0">
                <h3 className="mb-1 text-center text-xs font-medium text-muted-foreground">
                  {label}
                </h3>
                <div
                  ref={listRef}
                  role="listbox"
                  aria-label={label}
                  aria-activedescendant={`${pickerId}-${kind}-${selected}`}
                  tabIndex={0}
                  onKeyDown={(event) => handleListKeyDown(event, kind)}
                  className="max-h-52 min-h-36 overflow-y-auto overscroll-contain rounded-md border border-border p-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {Array.from({ length: count }, (_, option) => (
                    <button
                      key={option}
                      id={`${pickerId}-${kind}-${option}`}
                      type="button"
                      role="option"
                      aria-selected={selected === option}
                      tabIndex={-1}
                      onClick={() => {
                        if (kind === "hour") setTime(option, minute);
                        else setTime(hour, option);
                      }}
                      className={cn(
                        "flex h-9 w-full items-center justify-center rounded-sm text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected === option
                          ? "bg-primary text-primary-foreground"
                          : "hover:bg-accent hover:text-accent-foreground",
                      )}
                    >
                      {padTime(option)}
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        {value ? (
          <div className="mt-3 flex justify-end border-t border-border pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Clear
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
