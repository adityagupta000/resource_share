import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useFormDraft } from "@/hooks/use-form-draft";
import { FORM_DRAFT_PREFIX } from "@/lib/form-drafts";

function DraftHarness() {
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft(
    "profile",
    { name: "", password: "" },
    { userId: "user-1", persistFields: ["name"] },
  );

  return (
    <div>
      <label>
        Name
        <input
          value={formData.name}
          onChange={(event) =>
            setFormData({ ...formData, name: event.target.value })
          }
        />
      </label>
      <label>
        Password
        <input
          value={formData.password}
          onChange={(event) =>
            setFormData({ ...formData, password: event.target.value })
          }
        />
      </label>
      <button onClick={clearDraft}>Clear</button>
      <button onClick={resetDraft}>Reset</button>
    </div>
  );
}

describe("useFormDraft", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("restores only allowed fields from the user-specific tab draft", async () => {
    const key = `${FORM_DRAFT_PREFIX}user:user-1:profile`;
    window.sessionStorage.setItem(
      key,
      JSON.stringify({ name: "Saved name", password: "must-not-restore" }),
    );

    render(<DraftHarness />);

    await waitFor(() => {
      expect(screen.getByLabelText("Name")).toHaveValue("Saved name");
    });
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("omits excluded fields when saving and clears drafts on request", async () => {
    const key = `${FORM_DRAFT_PREFIX}user:user-1:profile`;
    render(<DraftHarness />);

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Updated name" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "do-not-store" },
    });

    await waitFor(() => {
      expect(window.sessionStorage.getItem(key)).toBe(
        JSON.stringify({ name: "Updated name" }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });
});
