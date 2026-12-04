import { render, screen, waitFor } from "@testing-library/react";
import { Sidebar } from "@/components/dashboard/sidebar";
import type { Profile } from "@/lib/types";

jest.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: jest.fn() }),
}));

function profile(role: Profile["role"]): Profile {
  return {
    id: "123e4567-e89b-42d3-a456-426614174000",
    name: "Synthetic User",
    email: "synthetic@example.test",
    roll_number: null,
    semester: null,
    branch: null,
    role,
    profile_picture: null,
    reputation_score: 0,
    created_at: new Date(0).toISOString(),
    last_login: new Date(0).toISOString(),
  };
}

describe("maintenance history navigation", () => {
  it("shows the link to admins and hides it from moderators and students", async () => {
    const { rerender } = render(<Sidebar profile={profile("admin")} />);

    const maintenanceLinks = await screen.findAllByRole("link", {
      name: "Maintenance History",
    });
    expect(maintenanceLinks).toHaveLength(2);
    maintenanceLinks.forEach((link) =>
      expect(link).toHaveAttribute("href", "/admin/maintenance"),
    );

    rerender(<Sidebar profile={profile("moderator")} />);
    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: "Maintenance History" }),
      ).not.toBeInTheDocument();
    });

    rerender(<Sidebar profile={profile("student")} />);
    expect(
      screen.queryByRole("link", { name: "Maintenance History" }),
    ).not.toBeInTheDocument();
  });
});
