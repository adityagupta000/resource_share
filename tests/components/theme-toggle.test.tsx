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
    delete document.documentElement.dataset.themeReveal;
    document.documentElement.style.removeProperty("--theme-reveal-x");
    document.documentElement.style.removeProperty("--theme-reveal-y");
    document.documentElement.style.removeProperty("--theme-reveal-radius");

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

  it("uses the radial reveal on touch devices", () => {
    const pending = new Promise<void>(() => {});
    mockStartViewTransition.mockReturnValue({
      updateCallbackDone: pending,
      ready: pending,
      finished: pending,
    });
    render(<ThemeToggle />);

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));

    expect(mockStartViewTransition).toHaveBeenCalledTimes(1);
    expect(mockSetTheme).not.toHaveBeenCalled();
    expect(document.documentElement).toHaveAttribute("data-theme-reveal", "true");
  });
});
