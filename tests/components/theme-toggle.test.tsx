import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeToggle } from "@/components/theme-toggle";

const mockSetTheme = jest.fn();
const mockStartViewTransition = jest.fn();

jest.mock("next-themes", () => ({
  useTheme: () => ({
    setTheme: mockSetTheme,
    resolvedTheme: "light",
  }),
}));

describe("ThemeToggle", () => {
  let originalMatchMedia: PropertyDescriptor | undefined;
  let originalStartViewTransition: PropertyDescriptor | undefined;

  beforeEach(() => {
    mockSetTheme.mockReset();
    mockStartViewTransition.mockReset();
    originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
    originalStartViewTransition = Object.getOwnPropertyDescriptor(
      document,
      "startViewTransition",
    );

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes("pointer: coarse"),
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }),
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: mockStartViewTransition,
    });
  });

  afterEach(() => {
    if (originalMatchMedia) {
      Object.defineProperty(window, "matchMedia", originalMatchMedia);
    } else {
      Reflect.deleteProperty(window, "matchMedia");
    }

    if (originalStartViewTransition) {
      Object.defineProperty(
        document,
        "startViewTransition",
        originalStartViewTransition,
      );
    } else {
      Reflect.deleteProperty(document, "startViewTransition");
    }
  });

  it("switches theme without a view transition on touch devices", () => {
    render(<ThemeToggle />);

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));

    expect(mockSetTheme).toHaveBeenCalledWith("dark");
    expect(mockStartViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement).not.toHaveAttribute("data-theme-reveal");
  });
});
