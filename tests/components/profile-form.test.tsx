import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProfileForm } from "@/components/profile/profile-form";

const mockFetchWithCSRF = jest.fn();
const mockRefresh = jest.fn();

jest.mock("@/lib/csrf", () => ({
  fetchWithCSRF: (...args: unknown[]) => mockFetchWithCSRF(...args),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
jest.mock("next/image", () => ({
  __esModule: true,
  default: ({ unoptimized: _unoptimized, ...props }: Record<string, unknown>) =>
    require("react").createElement("img", props),
}));
jest.mock("sonner", () => ({
  toast: {
    error: jest.fn(),
    info: jest.fn(),
    success: jest.fn(),
  },
}));

const mockToast = jest.requireMock("sonner").toast as {
  error: jest.Mock;
  info: jest.Mock;
  success: jest.Mock;
};

describe("ProfileForm profile picture save flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.sessionStorage.clear();
    URL.createObjectURL = jest.fn(() => "blob:profile-picture");
    URL.revokeObjectURL = jest.fn();
  });

  it("waits for the picture upload and includes its asset when saving", async () => {
    const assetId = "00000000-0000-4000-8000-000000000003";
    let resolveUpload!: (response: Response) => void;
    const uploadResponse = new Promise<Response>((resolve) => {
      resolveUpload = resolve;
    });
    mockFetchWithCSRF
      .mockReturnValueOnce(uploadResponse)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { profile_picture: `/api/files/${assetId}` },
          }),
          { status: 200 },
        ),
      );

    render(
      <ProfileForm
        profile={null}
        email="new-user@example.test"
        userId="new-user-id"
      />,
    );

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "New user" },
    });
    const pictureInput = screen.getByLabelText("Profile picture");
    fireEvent.change(pictureInput, {
      target: {
        files: [new File(["picture"], "profile.png", { type: "image/png" })],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Upload picture" }));

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenCalledTimes(1);
    });
    expect(pictureInput).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();

    fireEvent.submit(screen.getByRole("button", { name: "Save Changes" }).closest("form")!);
    expect(mockFetchWithCSRF).toHaveBeenCalledTimes(1);

    resolveUpload(
      new Response(
        JSON.stringify({ success: true, data: { assetId } }),
        { status: 200 },
      ),
    );

    const saveButton = screen.getByRole("button", { name: "Save Changes" });
    await waitFor(() => expect(saveButton).toBeEnabled());
    expect(
      screen.queryByText("Wait for the picture upload to finish before saving."),
    ).not.toBeInTheDocument();
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenCalledTimes(2);
      expect(mockToast.success).toHaveBeenCalledWith(
        "Profile updated successfully.",
      );
    });

    const [, patchOptions] = mockFetchWithCSRF.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(patchOptions.body as string)).toMatchObject({
      profile_picture_asset_id: assetId,
    });
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("does not report a successful profile save for an unuploaded selected picture", () => {
    render(
      <ProfileForm
        profile={null}
        email="new-user@example.test"
        userId="new-user-id"
      />,
    );

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "New user" },
    });
    fireEvent.change(screen.getByLabelText("Profile picture"), {
      target: {
        files: [new File(["picture"], "profile.png", { type: "image/png" })],
      },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Save Changes" }).closest("form")!,
    );

    expect(
      screen.getByText(
        "Upload the selected picture before saving profile changes.",
      ),
    ).toBeInTheDocument();
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();
    expect(mockToast.success).not.toHaveBeenCalled();
  });
});
