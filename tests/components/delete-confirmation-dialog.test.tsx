/**
 * Component Tests: DeleteConfirmationDialog
 * Tests for the reusable delete confirmation dialog
 */
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DeleteConfirmationDialog } from "@/components/delete-confirmation-dialog";

// Mock the alert-dialog primitives to render simply
jest.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children, open }: any) =>
    open ? <div data-testid="alert-dialog">{children}</div> : null,
  AlertDialogContent: ({ children, ...props }: any) => (
    <div data-testid="alert-content" {...props}>
      {children}
    </div>
  ),
  AlertDialogHeader: ({ children }: any) => <div>{children}</div>,
  AlertDialogTitle: ({ children, ...props }: any) => (
    <h2 {...props}>{children}</h2>
  ),
  AlertDialogDescription: ({ children, ...props }: any) => (
    <div id="delete-description" {...props}>{children}</div>
  ),
  AlertDialogCancel: ({ children, ...props }: any) => (
    <button data-testid="cancel-btn" {...props}>
      {children}
    </button>
  ),
  AlertDialogAction: ({ children, onClick, ...props }: any) => (
    <button data-testid="confirm-btn" onClick={onClick} {...props}>
      {children}
    </button>
  ),
}));

describe("DeleteConfirmationDialog", () => {
  const defaultProps = {
    open: true,
    onOpenChange: jest.fn(),
    title: "Delete Resource",
    description: "Are you sure you want to delete this?",
    onConfirm: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should render when open=true", () => {
    render(<DeleteConfirmationDialog {...defaultProps} />);
    expect(screen.getByText("Delete Resource")).toBeInTheDocument();
    expect(
      screen.getByText("Are you sure you want to delete this?"),
    ).toBeInTheDocument();
  });

  it("should not render when open=false", () => {
    render(<DeleteConfirmationDialog {...defaultProps} open={false} />);
    expect(screen.queryByText("Delete Resource")).not.toBeInTheDocument();
  });

  it("should display item name when provided", () => {
    render(
      <DeleteConfirmationDialog {...defaultProps} itemName="DSA Notes.pdf" />,
    );
    expect(screen.getByText("DSA Notes.pdf")).toBeInTheDocument();
  });

  it("should show 'This action cannot be undone' warning", () => {
    render(<DeleteConfirmationDialog {...defaultProps} />);
    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument();
  });

  it("should display custom confirm/cancel text", () => {
    render(
      <DeleteConfirmationDialog
        {...defaultProps}
        confirmText="Remove"
        cancelText="Keep"
      />,
    );
    expect(screen.getByText("Remove")).toBeInTheDocument();
    expect(screen.getByText("Keep")).toBeInTheDocument();
  });

  it("should default to Delete/Cancel text", () => {
    render(<DeleteConfirmationDialog {...defaultProps} />);
    expect(screen.getByText("Delete")).toBeInTheDocument();
    expect(screen.getByText("Cancel")).toBeInTheDocument();
  });

  it("should call onConfirm when confirm button clicked", async () => {
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    render(
      <DeleteConfirmationDialog {...defaultProps} onConfirm={onConfirm} />,
    );

    fireEvent.click(screen.getByTestId("confirm-btn"));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
  });

  it("should call onOpenChange(false) after successful confirm", async () => {
    const onOpenChange = jest.fn();
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    render(
      <DeleteConfirmationDialog
        {...defaultProps}
        onOpenChange={onOpenChange}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByTestId("confirm-btn"));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("should show Deleting... text during async confirmation", async () => {
    let resolveConfirm: () => void;
    const onConfirm = jest.fn(
      () => new Promise<void>((resolve) => (resolveConfirm = resolve)),
    );

    render(
      <DeleteConfirmationDialog {...defaultProps} onConfirm={onConfirm} />,
    );

    fireEvent.click(screen.getByTestId("confirm-btn"));

    expect(screen.getByText("Deleting...")).toBeInTheDocument();

    resolveConfirm!();
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled();
    });
  });

  it("should disable buttons when isLoading=true", () => {
    render(<DeleteConfirmationDialog {...defaultProps} isLoading={true} />);

    expect(screen.getByTestId("cancel-btn")).toBeDisabled();
    expect(screen.getByTestId("confirm-btn")).toBeDisabled();
    expect(screen.getByText("Deleting...")).toBeInTheDocument();
  });

  it("should have aria-describedby for accessibility", () => {
    render(<DeleteConfirmationDialog {...defaultProps} />);
    const content = screen.getByTestId("alert-content");
    expect(content).toHaveAttribute("aria-describedby", "delete-description");
  });
});
