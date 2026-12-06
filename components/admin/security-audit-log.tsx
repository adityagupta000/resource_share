"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, ShieldAlert } from "lucide-react";

export interface AuditLogEntry {
  id: string;
  event_type: string;
  severity: "low" | "medium" | "high" | "critical";
  created_at: string;
  user_id?: string | null;
  actor_ref?: string | null;
  ip_address?: string | null;
  message?: string | null;
  user_name?: string | null;
  user_email?: string | null;
}

interface SecurityAuditLogProps {
  logs: AuditLogEntry[];
  showSensitiveDetails: boolean;
}

const SEVERITY_COLORS: Record<string, string> = {
  low: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  medium:
    "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
  high: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
  critical: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
};

const EVENT_LABELS: Record<string, string> = {
  login_success: "Login",
  login_failed: "Login Failed",
  logout: "Logout",
  signup: "Signup",
  email_confirmed: "Email Confirmed",
  password_changed: "Password Changed",
  password_reset: "Password Reset",
  rate_limit_exceeded: "Rate Limit",
  csrf_token_invalid: "CSRF Violation",
  unauthorized_access: "Unauthorized Access",
  admin_action: "Admin Action",
};

export function SecurityAuditLog({
  logs,
  showSensitiveDetails,
}: SecurityAuditLogProps) {
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [eventFilter, setEventFilter] = useState("all");

  const filtered = logs.filter((log) => {
    const matchesSearch =
      !search ||
      log.event_type.toLowerCase().includes(search.toLowerCase()) ||
      log.user_name?.toLowerCase().includes(search.toLowerCase()) ||
      log.actor_ref?.toLowerCase().includes(search.toLowerCase()) ||
      (showSensitiveDetails &&
        (log.message?.toLowerCase().includes(search.toLowerCase()) ||
          log.ip_address?.includes(search) ||
          log.user_id?.toLowerCase().includes(search.toLowerCase()) ||
          log.user_email?.toLowerCase().includes(search.toLowerCase())));

    const matchesSeverity =
      severityFilter === "all" || log.severity === severityFilter;

    const matchesEvent =
      eventFilter === "all" || log.event_type === eventFilter;

    return matchesSearch && matchesSeverity && matchesEvent;
  });

  const uniqueEvents = [...new Set(logs.map((l) => l.event_type))].sort();

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:items-center">
        <div className="relative col-span-2 min-w-0 sm:col-span-1 sm:flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={
              showSensitiveDetails
                ? "Search by event, account, IP, email, or message..."
                : "Search by event, account reference, or user..."
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9"
          />
        </div>
        <Select value={severityFilter} onValueChange={setSeverityFilter}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder="Severity" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All severities</SelectItem>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
          </SelectContent>
        </Select>
        <Select value={eventFilter} onValueChange={setEventFilter}>
          <SelectTrigger className="w-full sm:w-52">
            <SelectValue placeholder="Event type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {uniqueEvents.map((e) => (
              <SelectItem key={e} value={e}>
                {EVENT_LABELS[e] ?? e}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <p className="text-sm text-muted-foreground">
        Showing {filtered.length} of {logs.length} loaded entries (up to 200
        most recent; no date filter)
      </p>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 gap-2">
            <ShieldAlert className="h-8 w-8 text-muted-foreground" />
            <p className="text-muted-foreground">No log entries found</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((log) => (
            <Card key={log.id} className="overflow-hidden">
              <CardContent className="p-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={SEVERITY_COLORS[log.severity]}>
                      {log.severity}
                    </Badge>
                    <span className="font-medium text-sm">
                      {EVENT_LABELS[log.event_type] ?? log.event_type}
                    </span>
                    {log.user_name && (
                      <span className="text-sm text-muted-foreground">
                        — {log.user_name}
                        {log.user_email && (
                          showSensitiveDetails && (
                            <span className="ml-1">({log.user_email})</span>
                          )
                        )}
                      </span>
                    )}
                    {!showSensitiveDetails && log.actor_ref && (
                      <span className="text-xs text-muted-foreground">
                        Ref: {log.actor_ref}
                      </span>
                    )}
                    {showSensitiveDetails && log.user_id && (
                      <span className="text-xs text-muted-foreground">
                        Account ID: {log.user_id}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {showSensitiveDetails && log.ip_address && (
                    <span>IP: {log.ip_address}</span>
                  )}
                  {showSensitiveDetails && log.message && (
                    <span className="text-foreground/70">{log.message}</span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
