"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestPreviewAction } from "@/components/preview/preview-provider";

interface StaffActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actionLabel: string;
  targetName: string;
  isLoading: boolean;
  isPreview?: boolean;
  previewTrigger?: HTMLElement | null;
  onConfirm?: (password: string) => Promise<boolean>;
}

export function StaffActionDialog({
  open,
  onOpenChange,
  actionLabel,
  targetName,
  isLoading,
  isPreview = false,
  previewTrigger,
  onConfirm,
}: StaffActionDialogProps) {
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (!open) {
      setPassword("");
    }
  }, [open]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPreview) {
      requestPreviewAction("staff", "staff action", previewTrigger);
      onOpenChange(false);
      return;
    }
    if (!onConfirm) return;
    const succeeded = await onConfirm(password);
    setPassword("");
    if (succeeded) {
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Confirm {actionLabel.toLowerCase()}</DialogTitle>
            <DialogDescription>
              {actionLabel} for <span className="font-medium text-foreground">{targetName}</span>.
            </DialogDescription>
          </DialogHeader>
          {!isPreview && (
            <div className="space-y-2">
              <label htmlFor="staff-action-password" className="text-sm font-medium">
                Action password
              </label>
              <Input
                id="staff-action-password"
                name="actionPassword"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                disabled={isLoading}
                autoFocus
              />
            </div>
          )}
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              disabled={isLoading}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || (!isPreview && !password)}>
              {isLoading ? "Confirming..." : actionLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
