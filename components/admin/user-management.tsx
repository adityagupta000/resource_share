"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Profile } from "@/lib/types";
import { Search, Crown, Shield } from "lucide-react";

interface UserManagementProps {
  users: Profile[];
}

export function UserManagement({ users }: UserManagementProps) {
  const [search, setSearch] = useState("");

  const filteredUsers = users.filter(
    (user) =>
      user.name.toLowerCase().includes(search.toLowerCase()) ||
      user.email.toLowerCase().includes(search.toLowerCase()) ||
      user.roll_number?.toLowerCase().includes(search.toLowerCase()),
  );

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
    };
    return colors[role] || colors.student;
  };
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search the latest 50 users by name, email, or roll number..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="grid gap-3">
        {filteredUsers.map((user) => {
          const roleColor = getRoleBadgeColor(user.role);
          return (
            <Card
              key={user.id}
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
                      {user.role}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm text-muted-foreground font-mono">
                    <span className="inline-flex items-center gap-1">
                      {user.email}
                    </span>
                    {user.roll_number && (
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
    </div>
  );
}
