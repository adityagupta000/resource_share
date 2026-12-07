"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Crown, Shield } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";
import { StaffActionDialog } from "@/components/admin/staff-action-dialog";

export interface AdminUser {
  account_ref: string;
  user_id?: string;
  name: string;
  email?: string;
  roll_number?: string | null;
  semester: number | null;
  branch: string | null;
  role: "student" | "admin" | "moderator" | null;
  is_suspended?: boolean;
}

type RoleSelection = NonNullable<AdminUser["role"]> | "unassigned";

interface UserManagementProps {
  users: AdminUser[];
  canSearchEmail: boolean;
  canEditRoles: boolean;
  currentAdminId?: string;
  isPreview?: boolean;
}

function getRoleMap(users: AdminUser[]) {
  const roles: Record<string, RoleSelection> = {};
  for (const user of users) {
    roles[user.account_ref] = user.role ?? "unassigned";
  }
  return roles;
}

export function UserManagement({
  users,
  canSearchEmail,
  canEditRoles,
  currentAdminId,
  isPreview = false,
}: UserManagementProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selectedRoles, setSelectedRoles] = useState(() => getRoleMap(users));
  const [actionReasons, setActionReasons] = useState<Record<string, string>>({});
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    user: AdminUser;
    action: { role: RoleSelection } | { action: "suspend" | "restore" };
    trigger: HTMLElement | null;
  } | null>(null);

  useEffect(() => {
    setSelectedRoles(getRoleMap(users));
  }, [users]);

  const filteredUsers = users.filter(
    (user) =>
      user.name.toLowerCase().includes(search.toLowerCase()) ||
      user.account_ref.toLowerCase().includes(search.toLowerCase()) ||
      (canSearchEmail &&
        (user.email?.toLowerCase().includes(search.toLowerCase()) ||
          user.roll_number?.toLowerCase().includes(search.toLowerCase()))),
  );

  const openAction = (
    user: AdminUser,
    action: { role: RoleSelection } | { action: "suspend" | "restore" },
    trigger: HTMLElement,
  ) => {
    const reason = actionReasons[user.account_ref]?.trim() ?? "";
    if (!user.user_id || !reason) {
      return;
    }
    if (
      user.user_id === currentAdminId &&
      ("action" in action
        ? action.action === "suspend"
        : action.role !== "admin")
    ) {
      return;
    }

    const body =
      "role" in action
        ? action.role === "unassigned" || action.role === user.role
          ? null
          : { role: action.role, reason }
        : { action: action.action, reason };
    if (!body) {
      return;
    }

    setPendingAction({ user, action, trigger });
  };

  const confirmAction = async (actionPassword: string): Promise<boolean> => {
    if (!pendingAction) {
      return false;
    }
    const { user, action } = pendingAction;
    const userId = user.user_id;
    if (!userId) {
      return false;
    }
    const reason = actionReasons[user.account_ref]?.trim() ?? "";
    const actionBody =
      "role" in action
        ? { role: action.role, reason, actionPassword }
        : { action: action.action, reason, actionPassword };

    setUpdatingUserId(userId);
    try {
      const response = await fetchWithCSRF(
        `/api/admin/users/${encodeURIComponent(userId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(actionBody),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(result?.error || "Failed to update user access");
        return false;
      }

      toast.success(
        "role" in action
          ? `Role updated to ${action.role}`
          : action.action === "suspend"
            ? "Account access suspended"
            : "Account access restored",
      );
      setActionReasons((current) => ({
        ...current,
        [user.account_ref]: "",
      }));
      router.refresh();
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update user access",
      );
      return false;
    } finally {
      setUpdatingUserId(null);
    }
  };

  const getRoleBadgeColor = (role: string) => {
    const colors: Record<
      string,
      { bg: string; text: string; border: string; icon: React.ReactNode }
    > = {
      admin: {
        bg: "bg-red-500/10",
        text: "text-red-600",
        border: "border-red-500/20",
        icon: <Crown className="h-3 w-3" />,
      },
      moderator: {
        bg: "bg-orange-500/10",
        text: "text-orange-600",
        border: "border-orange-500/20",
        icon: <Shield className="h-3 w-3" />,
      },
      student: {
        bg: "bg-blue-500/10",
        text: "text-blue-600",
        border: "border-blue-500/20",
        icon: null,
      },
      unassigned: {
        bg: "bg-muted",
        text: "text-muted-foreground",
        border: "border-border",
        icon: null,
      },
    };
    return colors[role] || colors.student;
  };
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={
            canSearchEmail
              ? "Search by name, email, or roll number..."
              : "Search by name or account reference..."
          }
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 border-border/70 bg-background pl-10"
        />
      </div>

      <div className="grid gap-3">
        {filteredUsers.map((user) => {
          const roleColor = getRoleBadgeColor(user.role ?? "unassigned");
          const selectedRole = selectedRoles[user.account_ref] ?? "unassigned";
          const reason = actionReasons[user.account_ref] ?? "";
          const roleChangeNeedsReason =
            selectedRole !== (user.role ?? "unassigned") && !reason.trim();
          const isSelf = user.user_id === currentAdminId;
          const isBusy = updatingUserId === user.user_id;
          return (
            <Card
              key={user.account_ref}
              className={`border-2 p-4 sm:p-6 transition-all hover:shadow-md hover:border-blue-500/50 ${roleColor.border} bg-linear-to-br ${roleColor.bg} to-transparent`}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-base">{user.name}</h3>
                    <div
                      className={`px-2 py-1 rounded-lg ${roleColor.bg} ${roleColor.text} ${roleColor.border} border text-xs font-semibold flex items-center gap-1 uppercase tracking-wide`}
                    >
                      {roleColor.icon}
                      {user.role ?? "unassigned"}
                    </div>
                    {user.is_suspended && (
                      <span className="rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive">
                        Suspended
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm text-muted-foreground font-mono">
                    <span className="inline-flex items-center gap-1">
                      {canSearchEmail && user.email ? (
                        <span>{user.email}</span>
                      ) : (
                        <span>Ref: {user.account_ref}</span>
                      )}
                    </span>
                    {canSearchEmail && user.roll_number && (
                      <span className="inline-flex items-center gap-1">
                        {user.roll_number}
                      </span>
                    )}
                    {user.branch && user.semester && (
                      <span className="inline-flex items-center gap-1">
                        {user.branch} - Sem {user.semester}
                      </span>
                    )}
                  </div>
                </div>
                {canEditRoles && user.user_id && (
                  <div className="flex flex-col items-stretch gap-2 sm:items-end">
                    <Input
                      key={selectedRole}
                      aria-label={`Reason for actions on ${user.name}`}
                      aria-invalid={roleChangeNeedsReason}
                      placeholder="Reason required"
                      maxLength={500}
                      value={reason}
                      className={
                        roleChangeNeedsReason ? "role-reason-blink" : undefined
                      }
                      onChange={(event) =>
                        setActionReasons((current) => ({
                          ...current,
                          [user.account_ref]: event.target.value,
                        }))
                      }
                      disabled={isBusy}
                    />
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <label
                          htmlFor={`user-role-${user.account_ref}`}
                          className="text-xs text-muted-foreground"
                        >
                          Change role
                        </label>
                        <Select
                          value={selectedRole}
                          onValueChange={(role) => {
                            if (
                              role === "unassigned" ||
                              role === "student" ||
                              role === "moderator" ||
                              role === "admin"
                            ) {
                              setSelectedRoles((current) => ({
                                ...current,
                                [user.account_ref]: role,
                              }));
                            }
                          }}
                          disabled={isBusy}
                        >
                          <SelectTrigger
                            id={`user-role-${user.account_ref}`}
                            aria-label={`Role for ${user.name}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned" disabled>
                              Unassigned
                            </SelectItem>
                            <SelectItem value="student">Student</SelectItem>
                            <SelectItem value="moderator">Moderator</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <Button
                        type="button"
                        onClick={(event) =>
                          openAction(user, { role: selectedRole }, event.currentTarget)
                        }
                        disabled={
                          isBusy ||
                          !reason.trim() ||
                          selectedRole === "unassigned" ||
                          selectedRole === user.role ||
                          (isSelf && selectedRole !== "admin")
                        }
                        aria-label={`Save role for ${user.name}`}
                      >
                        {isBusy ? "Saving..." : "Save role"}
                      </Button>
                      <Button
                        type="button"
                        variant={user.is_suspended ? "default" : "outline"}
                        onClick={(event) =>
                          openAction(user, {
                            action: user.is_suspended ? "restore" : "suspend",
                          }, event.currentTarget)
                        }
                        disabled={isBusy || !reason.trim() || isSelf}
                        aria-label={
                          user.is_suspended
                            ? `Restore access for ${user.name}`
                            : `Suspend account for ${user.name}`
                        }
                      >
                        {user.is_suspended ? "Restore access" : "Suspend"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {filteredUsers.length === 0 && (
        <Card className="border-2 p-12 text-center bg-muted/30">
          <p className="text-muted-foreground">
            No users found matching your search.
          </p>
        </Card>
      )}
      {pendingAction && (
        <StaffActionDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setPendingAction(null);
            }
          }}
          isPreview={isPreview}
          previewTrigger={pendingAction.trigger}
          actionLabel={
            "role" in pendingAction.action
              ? `Change role to ${pendingAction.action.role}`
              : pendingAction.action.action === "suspend"
                ? "Suspend account"
                : "Restore account access"
          }
          targetName={pendingAction.user.name}
          isLoading={updatingUserId !== null}
          onConfirm={confirmAction}
        />
      )}
    </div>
  );
}
