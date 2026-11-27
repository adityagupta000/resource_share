import { render, screen } from "@testing-library/react";
import { addDays, startOfDay } from "date-fns";
import type { Assignment } from "@/lib/types";
import { UpcomingDeadlines } from "@/components/dashboard/upcoming-deadlines";

function assignment(id: string, dueDate: Date): Assignment {
  return {
    id,
    user_id: "00000000-0000-4000-8000-000000000001",
    title: id,
    subject: null,
    description: null,
    due_date: dueDate.toISOString(),
    priority: "medium",
    status: "pending",
    reminder_sent: false,
    created_at: new Date().toISOString(),
    completed_at: null,
  };
}

describe("UpcomingDeadlines", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("labels deadlines by calendar date rather than elapsed 24-hour periods", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-03-10T12:00:00"));
    render(
      <UpcomingDeadlines
        assignments={[
          assignment("today", new Date("2026-03-10T23:59:00")),
          assignment("tomorrow", new Date("2026-03-11T00:01:00")),
          assignment("overdue", new Date("2026-03-09T23:59:00")),
          assignment("later", addDays(startOfDay(new Date()), 3)),
        ]}
      />,
    );

    expect(screen.getByText("Due today")).toBeInTheDocument();
    expect(screen.getByText("Due tomorrow")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(screen.getByText("3 days left")).toBeInTheDocument();
  });
});
