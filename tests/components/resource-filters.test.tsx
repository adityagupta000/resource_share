import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResourceFilters } from "@/components/resources/resource-filters";

const mockPush = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

describe("ResourceFilters", () => {
  beforeAll(() => {
    Object.defineProperties(HTMLElement.prototype, {
      hasPointerCapture: {
        configurable: true,
        value: () => false,
      },
      setPointerCapture: {
        configurable: true,
        value: () => undefined,
      },
      releasePointerCapture: {
        configurable: true,
        value: () => undefined,
      },
      scrollIntoView: {
        configurable: true,
        value: () => undefined,
      },
    });
  });

  beforeEach(() => {
    mockPush.mockClear();
    window.history.replaceState({}, "", "/resources");
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("auto-searches after typing and exposes all filters inline", async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { container } = render(<ResourceFilters />);
    const search = screen.getByPlaceholderText("Search resources...");
    const selects = screen.getAllByRole("combobox");

    expect(selects.map((select) => select.getAttribute("aria-label"))).toEqual([
      "Category",
      "Semester",
      "Branch",
    ]);
    expect(screen.queryByRole("button", { name: "Search" })).not.toBeInTheDocument();
    expect(container.querySelector(".rounded-lg.border")).not.toBeInTheDocument();

    await user.type(search, "linear algebra");
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(350);
    });
    expect(mockPush).toHaveBeenCalledWith("/resources?search=linear+algebra");
  });

  it("submits a search immediately on Enter", async () => {
    const user = userEvent.setup();
    render(<ResourceFilters />);

    await user.type(screen.getByPlaceholderText("Search resources..."), "calculus");
    await user.keyboard("{Enter}");

    expect(mockPush).toHaveBeenCalledWith("/resources?search=calculus");
  });

  it("keeps automatic search enabled after clearing filters with no search text", async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    window.history.replaceState({}, "", "/resources?category=books");
    render(<ResourceFilters />);

    await user.click(screen.getByRole("button", { name: /Clear/ }));
    await user.type(screen.getByPlaceholderText("Search resources..."), "notes");
    await act(async () => {
      jest.advanceTimersByTime(350);
    });

    expect(mockPush).toHaveBeenLastCalledWith(
      "/resources?category=books&search=notes",
    );
  });

  it("applies filter selections, keeps Clear filters available, and restores search from URL changes", async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      "",
      "/resources?search=algebra&category=books&semester=2",
    );
    const { rerender } = render(<ResourceFilters />);

    await user.click(screen.getByRole("combobox", { name: "Category" }));
    await user.click(screen.getByRole("option", { name: "Notes" }));

    expect(mockPush).toHaveBeenCalledWith(
      "/resources?search=algebra&category=notes&semester=2",
    );
    expect(screen.getByRole("button", { name: /Clear/ })).toBeVisible();

    await user.click(screen.getByRole("button", { name: /Clear/ }));
    expect(mockPush).toHaveBeenLastCalledWith("/resources");

    window.history.pushState({}, "", "/resources?search=calculus");
    rerender(<ResourceFilters />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Search resources...")).toHaveValue(
        "calculus",
      );
    });
  });
});
