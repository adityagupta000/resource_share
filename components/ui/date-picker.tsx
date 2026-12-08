"use client";

import * as React from "react";
import { format, startOfMonth } from "date-fns";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type DatePickerProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

function parseCalendarDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day, 12);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return undefined;
  }
  return date;
}

function toCalendarValue(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function DatePicker({
  id,
  name,
  value,
  onChange,
  ariaLabel,
  className,
  min,
  max,
  required = false,
  disabled = false,
  allowClear = false,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: DatePickerProps) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const selectedDate = parseCalendarDate(value);
  const minDate = min ? parseCalendarDate(min) : undefined;
  const maxDate = max ? parseCalendarDate(max) : undefined;
  const todayValue = toCalendarValue(new Date());
  const todayDate = parseCalendarDate(todayValue);
  const [open, setOpen] = React.useState(false);
  const [month, setMonth] = React.useState(() =>
    startOfMonth(selectedDate ?? new Date()),
  );
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const disabledDates = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ];
  const todayDisabled =
    (min !== undefined && todayValue < min) ||
    (max !== undefined && todayValue > max);

  const setDate = (date: Date) => {
    onChange(toCalendarValue(date));
    setOpen(false);
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) {
            setMonth(startOfMonth(selectedDate ?? new Date()));
          }
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            id={inputId}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-haspopup="dialog"
            aria-required={required || undefined}
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
            className={cn(
              "h-9 w-full min-w-0 justify-between bg-background px-3 text-left font-normal",
              !value && "text-muted-foreground",
              className,
            )}
          >
            <span className="truncate">
              {selectedDate ? format(selectedDate, "dd-MM-yyyy") : "Select date"}
            </span>
            <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          side="bottom"
          sideOffset={4}
          className="w-[min(20rem,calc(100vw-2rem))] p-2"
        >
          <Calendar
            mode="single"
            selected={selectedDate}
            month={month}
            onMonthChange={setMonth}
            onSelect={(date) => {
              if (date) setDate(date);
            }}
            disabled={disabledDates}
            captionLayout="label"
            className="mx-auto p-1"
          />
          <div className="flex items-center justify-between border-t border-border pt-2">
            {allowClear ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!value}
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                Clear
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={todayDisabled}
              onClick={() => todayDate && setDate(todayDate)}
            >
              Today
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {required ? (
        <input
          type="date"
          name={name}
          value={value}
          min={min}
          max={max}
          required
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onChange={() => undefined}
          onInvalid={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
