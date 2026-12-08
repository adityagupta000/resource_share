import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  PreviewProvider,
  requestPreviewAction,
} from "@/components/preview/preview-provider";

describe("PreviewProvider", () => {
  const originalFetch = window.fetch;
  const originalSendBeacon = navigator.sendBeacon;
  const mockFetch = jest.fn();
  const mockSelection = jest.fn();
  const mockSubmit = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    window.fetch = mockFetch;
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: jest.fn(),
    });
  });

  afterEach(() => {
    window.fetch = originalFetch;
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: originalSendBeacon,
    });
  });

  it("blocks mouse and keyboard file activation before selection and restores focus", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="student" hasRealSession={false} isPreview>
        <label htmlFor="sample-upload">Choose a file</label>
        <input
          id="sample-upload"
          type="file"
          onChange={mockSelection}
        />
      </PreviewProvider>,
    );
    const input = screen.getByLabelText("Choose a file");

    input.focus();
    fireEvent.click(input);
    expect(
      await screen.findByRole("heading", {
        name: "Upload files to your workspace",
      }),
    ).toBeVisible();
    expect(screen.getByText(
      "Create an account or sign in to upload files to your workspace.",
    )).toBeVisible();
    expect(mockSelection).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep exploring" }));
    expect(input).toHaveFocus();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("cleans up between blocked actions and restores each trigger after dismissal", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="student" hasRealSession={false} isPreview>
        <label htmlFor="preview-draft">Draft</label>
        <textarea id="preview-draft" defaultValue="Keep this draft" />
        <button
          type="button"
          onClick={() => requestPreviewAction("upload", "file upload")}
        >
          Choose attachment
        </button>
        <button
          type="button"
          onClick={() => requestPreviewAction("submit", "feedback")}
        >
          Submit feedback
        </button>
      </PreviewProvider>,
    );

    const draft = screen.getByLabelText("Draft");
    const uploadTrigger = screen.getByRole("button", {
      name: "Choose attachment",
    });
    const submitTrigger = screen.getByRole("button", {
      name: "Submit feedback",
    });
    await user.clear(draft);
    await user.type(draft, "Keep this draft");

    await user.click(uploadTrigger);
    expect(
      await screen.findByRole("heading", {
        name: "Upload files to your workspace",
      }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Keep exploring" }));
    expect(uploadTrigger).toHaveFocus();
    expect(draft).toHaveValue("Keep this draft");

    await user.click(submitTrigger);
    expect(
      await screen.findByRole("heading", {
        name: "Submission unavailable in preview",
      }),
    ).toBeVisible();
    await user.keyboard("{Escape}");

    expect(submitTrigger).toHaveFocus();
    expect(draft).toHaveValue("Keep this draft");

    await user.click(uploadTrigger);
    expect(
      await screen.findByRole("heading", {
        name: "Upload files to your workspace",
      }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(uploadTrigger).toHaveFocus();
    expect(draft).toHaveValue("Keep this draft");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("blocks file-form submission and does not issue the upload request", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="student" hasRealSession={false} isPreview>
        <form
          action="/api/upload"
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            mockSubmit();
          }}
        >
          <input type="file" aria-label="Attachment" />
          <button type="submit">Upload</button>
        </form>
      </PreviewProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(
      await screen.findByText(
        "Create an account or sign in to upload files to your workspace.",
      ),
    ).toBeVisible();
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("blocks drag-and-drop, preserves form values, and restores drop focus", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="student" hasRealSession={false} isPreview>
        <form action="/api/upload" method="post">
          <label htmlFor="draft-title">Title</label>
          <input id="draft-title" name="title" defaultValue="" />
          <div data-testid="drop-zone">Drop a file</div>
        </form>
      </PreviewProvider>,
    );
    const title = screen.getByLabelText("Title");
    await user.type(title, "Preserved preview title");
    const dropZone = screen.getByTestId("drop-zone");
    fireEvent.drop(dropZone, {
      dataTransfer: {
        files: [new File(["sample"], "sample.pdf", { type: "application/pdf" })],
      },
    });

    expect(
      await screen.findByRole("heading", {
        name: "Upload files to your workspace",
      }),
    ).toBeVisible();
    expect(title).toHaveValue("Preserved preview title");
    expect(mockFetch).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep exploring" }));
    expect(title).toHaveValue("Preserved preview title");
  });

  it("shows staff restrictions without asking preview visitors for an action password", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="admin" hasRealSession={false} isPreview>
        <button
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("campusconnect:preview-action-blocked", {
                detail: { kind: "staff", label: "staff action" },
              }),
            )
          }
        >
          Suspend account
        </button>
      </PreviewProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Suspend account" }));

    expect(
      await screen.findByText(
        "You can review this screen in preview mode. Only authorized staff can make changes.",
      ),
    ).toBeVisible();
    expect(screen.queryByLabelText("Action password")).not.toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("does not intercept live dashboard submissions or requests", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="student" hasRealSession={false} isPreview={false}>
        <form
          action="/api/resources"
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            mockSubmit();
          }}
        >
          <button type="submit">Submit resource</button>
        </form>
      </PreviewProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Submit resource" }));
    await window.fetch("/api/resources");

    expect(mockSubmit).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith("/api/resources");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
