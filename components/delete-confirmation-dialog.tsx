"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { requestPreviewAction } from "@/components/preview/preview-provider";

interface DeleteConfirmationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  itemName?: string;
  isLoading?: boolean;
  onConfirm: (actionPassword?: string) => void | boolean | Promise<void | boolean>;
  confirmText?: string;
  cancelText?: string;
  actionPasswordRequired?: boolean;
  isPreview?: boolean;
  previewTrigger?: HTMLElement | null;
}

export function DeleteConfirmationDialog({
  open,
  onOpenChange,
  title,
  description,
  itemName,
  isLoading = false,
  onConfirm,
  confirmText = "Delete",
  cancelText = "Cancel",
  actionPasswordRequired = false,
  isPreview = false,
  previewTrigger,
}: DeleteConfirmationDialogProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [actionPassword, setActionPassword] = useState("");

  const handleConfirm = async () => {
    if (isPreview) {
      requestPreviewAction("staff", "staff action", previewTrigger);
      onOpenChange(false);
      return;
    }
    setIsConfirming(true);
    try {
      const succeeded = await onConfirm(actionPassword);
      setActionPassword("");
      if (succeeded !== false) {
        onOpenChange(false);
      }
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setActionPassword("");
        }
        onOpenChange(nextOpen);
      }}
    >
      <AlertDialogContent
        className="max-w-sm"
        aria-describedby="delete-description"
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl">{title}</AlertDialogTitle>
          <AlertDialogDescription
            id="delete-description"
            className="space-y-2"
          >
            <div>{description}</div>
            {itemName && (
              <div className="font-semibold text-foreground">{itemName}</div>
            )}
            {actionPasswordRequired && !isPreview && (
              <div className="space-y-2 pt-2">
                <label
                  htmlFor="delete-action-password"
                  className="text-sm font-medium text-foreground"
                >
                  Action password
                </label>
                <Input
                  id="delete-action-password"
                  name="actionPassword"
                  type="password"
                  autoComplete="current-password"
                  value={actionPassword}
                  onChange={(event) => setActionPassword(event.target.value)}
                  disabled={isConfirming || isLoading}
                  required
                />
              </div>
            )}
            <div className="text-destructive font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              This action cannot be undone.
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex gap-3 justify-end pt-4">
          <AlertDialogCancel disabled={isConfirming || isLoading}>
            {cancelText}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
            disabled={
              isConfirming ||
              isLoading ||
              (actionPasswordRequired && !isPreview && !actionPassword)
            }
            className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
          >
            {isConfirming || isLoading ? "Deleting..." : confirmText}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
