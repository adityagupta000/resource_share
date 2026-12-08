import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { DatePicker } from "@/components/ui/date-picker";
import { TimePicker } from "@/components/ui/time-picker";

function DatePickerHarness({
  initialValue = "2026-12-04",
  min,
}: {
  initialValue?: string;
  min?: string;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <div>
      <label htmlFor="test-date">Date</label>
      <DatePicker
        id="test-date"
        value={value}
        onChange={setValue}
        min={min}
        allowClear
      />
      <output>{value}</output>
    </div>
  );
}

function TimePickerHarness() {
  const [value, setValue] = useState("00:00");
  return (
    <div>
      <label htmlFor="test-time">Time</label>
      <TimePicker id="test-time" value={value} onChange={setValue} />
      <output>{value}</output>
    </div>
  );
}

function localDateToken(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString();
}

describe("shared date and time pickers", () => {
  it("selects date-only values without shifting the calendar day", async () => {
    const user = userEvent.setup();
    render(<DatePickerHarness />);

    await user.click(screen.getByRole("button", { name: "Date" }));
    const dialog = screen.getByRole("dialog");
    const dateButton = dialog.querySelector<HTMLButtonElement>(
      `[data-slot="calendar"] button[data-day="${localDateToken("2026-12-05")}"]`,
    );
    expect(dateButton).not.toBeNull();
    await user.click(dateButton!);

    expect(screen.getByText("2026-12-05")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Date" })).toHaveTextContent(
      "05-12-2026",
    );
    expect(screen.getByRole("button", { name: "Date" })).toHaveFocus();
  });

  it("disables dates before the minimum and offers clear for optional dates", async () => {
    const user = userEvent.setup();
    render(<DatePickerHarness min="2026-12-05" />);

    await user.click(screen.getByRole("button", { name: "Date" }));
    const dialog = screen.getByRole("dialog");
    const dayBeforeMinimum = dialog.querySelector<HTMLButtonElement>(
      `[data-slot="calendar"] button[data-day="${localDateToken("2026-12-04")}"]`,
    );
    expect(dayBeforeMinimum).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Clear" }));
    expect(document.querySelector("output")).toHaveTextContent("");
  });

  it("keeps required form validation on the accessible picker trigger", () => {
    render(
      <form>
        <label htmlFor="required-date">Due Date</label>
        <DatePicker
          id="required-date"
          name="dueDate"
          value=""
          onChange={() => undefined}
          required
        />
      </form>,
    );

    expect(screen.getByRole("button", { name: "Due Date" })).toHaveAttribute(
      "aria-required",
      "true",
    );
    expect(
      document.querySelector<HTMLInputElement>(
        'input[type="date"][name="dueDate"]',
      ),
    ).toBeRequired();
    expect(document.querySelector("form")).not.toBeValid();
  });

  it("dismisses the date popover with Escape and restores focus", async () => {
    const user = userEvent.setup();
    render(<DatePickerHarness />);

    const trigger = screen.getByRole("button", { name: "Date" });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("supports 24-hour hour/minute selection and keyboard navigation", async () => {
    const user = userEvent.setup();
    render(<TimePickerHarness />);

    const trigger = screen.getByRole("button", { name: "Time" });
    await user.click(trigger);
    const hours = screen.getByRole("listbox", { name: "Hours" });
    const minutes = screen.getByRole("listbox", { name: "Minutes" });
    expect(within(hours).getByRole("option", { name: "00" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(within(hours).getByRole("option", { name: "23" }));
    await user.click(within(minutes).getByRole("option", { name: "59" }));
    expect(screen.getByText("23:59", { selector: "output" })).toBeInTheDocument();
    expect(within(hours).getByRole("option", { name: "23" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(minutes).getByRole("option", { name: "59" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    hours.focus();
    fireEvent.keyDown(hours, { key: "Home" });
    expect(screen.getByText("00:59", { selector: "output" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });
});
