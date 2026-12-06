"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Download,
} from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";

// The build copies the pinned PDF.js worker into public/.
if (typeof window !== "undefined") {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
}

function isRenderingCancelledError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;

  return (
    error.name === "RenderingCancelledException" ||
    error.message.toLowerCase().includes("rendering cancelled")
  );
}

interface PDFViewerProps {
  fileUrl: string;
  onDownload: () => void;
  showDownloadButton?: boolean;
  compact?: boolean;
}

export function PDFViewer({
  fileUrl,
  onDownload,
  showDownloadButton = true,
  compact = false,
}: PDFViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<any>(null);
  const loadingTaskRef = useRef<any>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [fitScale, setFitScale] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [fitReady, setFitReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [flipDirection, setFlipDirection] = useState<
    "forward" | "backward" | null
  >(null);
  const transitionTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined);
  const scale = fitScale * zoom;

  // Load PDF document
  useEffect(() => {
    let isActive = true;

    const loadPDF = async () => {
      setLoading(true);
      setError(null);
      setCurrentPage(1);
      setPdfDoc(null);
      setTotalPages(0);
      setFitScale(1);
      setZoom(1);
      setFitReady(false);

      try {
        if (loadingTaskRef.current) {
          loadingTaskRef.current.destroy();
          loadingTaskRef.current = null;
        }

        const loadingTask = pdfjsLib.getDocument({
          url: fileUrl,
          withCredentials: true,
          disableStream: true,
          disableAutoFetch: true,
        });
        loadingTaskRef.current = loadingTask;

        const pdf = await loadingTask.promise;
        if (!isActive || loadingTaskRef.current !== loadingTask) {
          return;
        }

        setPdfDoc(pdf);
        setTotalPages(pdf.numPages);
        setLoading(false);
      } catch (err) {
        if (!isActive || isRenderingCancelledError(err)) {
          return;
        }

        console.error("Error loading PDF:", err);
        setError(
          "Failed to load PDF. The file may be corrupted or unavailable.",
        );
        setLoading(false);
      } finally {
        if (isActive) {
          loadingTaskRef.current = null;
        }
      }
    };

    loadPDF();

    return () => {
      isActive = false;
      if (loadingTaskRef.current) {
        loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
    };
  }, [fileUrl]);

  useEffect(() => {
    const container = containerRef.current;
    if (!pdfDoc || !container) return;

    let isActive = true;
    let lastWidth = 0;
    let updateSequence = 0;
    const updateFit = async () => {
      const horizontalPadding = compact
        ? 24
        : window.matchMedia("(min-width: 640px)").matches
          ? 64
          : 32;
      const availableWidth = container.clientWidth - horizontalPadding;
      if (availableWidth <= 0 || availableWidth === lastWidth) return;
      lastWidth = availableWidth;
      const currentUpdate = ++updateSequence;

      try {
        const page = await pdfDoc.getPage(currentPage);
        const pageWidth = page.getViewport({ scale: 1 }).width;
        if (
          !isActive ||
          currentUpdate !== updateSequence ||
          pageWidth <= 0
        ) {
          return;
        }

        setFitScale(Math.min(1, availableWidth / pageWidth));
        setFitReady(true);
      } catch (error) {
        if (!isActive || isRenderingCancelledError(error)) return;
        console.error("Error fitting PDF preview to its container:", error);
        setError("Failed to size the PDF preview. Please try again.");
      }
    };

    setFitReady(false);
    void updateFit();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => {
        void updateFit();
      });
      observer.observe(container);
      return () => {
        isActive = false;
        observer.disconnect();
      };
    }

    window.addEventListener("resize", updateFit);
    return () => {
      isActive = false;
      window.removeEventListener("resize", updateFit);
    };
  }, [compact, currentPage, pdfDoc]);

  // Render current page
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || !fitReady) return;

    const renderPage = async () => {
      setRendering(true);
      try {
        // Cancel any previous render task
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        const page = await pdfDoc.getPage(currentPage);
        const canvas = canvasRef.current;
        if (!canvas) {
          setRendering(false);
          return;
        }

        const context = canvas.getContext("2d");
        if (!context) {
          setRendering(false);
          return;
        }

        const viewport = page.getViewport({ scale });

        // Clear canvas before rendering
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        context.clearRect(0, 0, canvas.width, canvas.height);

        // Render PDF page
        const renderContext = {
          canvasContext: context,
          viewport: viewport,
        };

        const renderTask = page.render(renderContext);
        renderTaskRef.current = renderTask;

        await renderTask.promise;

        // Only set rendering to false if this is still the current render task
        if (renderTaskRef.current === renderTask) {
          renderTaskRef.current = null;
          setRendering(false);
        }
      } catch (err) {
        // Don't log cancellation errors as they're expected when switching pages/zoom
        if (!isRenderingCancelledError(err)) {
          console.error("Error rendering page:", err);
        }
        setRendering(false);
      }
    };

    renderPage();

    // Cleanup: cancel render task on unmount or when dependencies change
    return () => {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [fitReady, pdfDoc, currentPage, scale]);

  const goToNextPage = useCallback(() => {
    if (currentPage < totalPages && !isTransitioning) {
      setIsTransitioning(true);
      setFlipDirection("forward");
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
      // Fade out (400ms) + fade in (400ms) = 800ms total
      transitionTimeoutRef.current = setTimeout(() => {
        setCurrentPage((prev) => Math.min(prev + 1, totalPages));
        // Keep fade-in animation for 400ms more
        transitionTimeoutRef.current = setTimeout(() => {
          setFlipDirection(null);
          setIsTransitioning(false);
        }, 400);
      }, 400);
    }
  }, [currentPage, totalPages, isTransitioning]);

  const goToPrevPage = useCallback(() => {
    if (currentPage > 1 && !isTransitioning) {
      setIsTransitioning(true);
      setFlipDirection("backward");
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
      // Fade out (400ms) + fade in (400ms) = 800ms total
      transitionTimeoutRef.current = setTimeout(() => {
        setCurrentPage((prev) => Math.max(prev - 1, 1));
        // Keep fade-in animation for 400ms more
        transitionTimeoutRef.current = setTimeout(() => {
          setFlipDirection(null);
          setIsTransitioning(false);
        }, 400);
      }, 400);
    }
  }, [currentPage, isTransitioning]);

  const zoomIn = useCallback(() => {
    setZoom((prev) => Math.min(prev + 0.25, 3));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((prev) => Math.max(prev - 0.25, 0.5));
  }, []);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
    };
  }, []);

  // ✅ Keyboard navigation
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && currentPage > 1 && !isTransitioning) {
        goToPrevPage();
      } else if (
        e.key === "ArrowRight" &&
        currentPage < totalPages &&
        !isTransitioning
      ) {
        goToNextPage();
      } else if (e.key === "+" || e.key === "=") {
        zoomIn();
      } else if (e.key === "-") {
        zoomOut();
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => {
      window.removeEventListener("keydown", handleKeyPress);
    };
  }, [
    currentPage,
    totalPages,
    isTransitioning,
    goToNextPage,
    goToPrevPage,
    zoomIn,
    zoomOut,
  ]);

  if (loading) {
    return (
      <div className={`flex flex-col items-center justify-center space-y-4 ${compact ? "py-10" : "py-20"}`}>
        <div className="animate-spin inline-flex items-center justify-center">
          <div className="h-12 w-12 rounded-full border-4 border-primary/20 border-t-primary" />
        </div>
        <p className="text-sm text-muted-foreground">Loading PDF preview...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`flex flex-col items-center justify-center space-y-4 ${compact ? "py-10" : "py-20"}`}>
        <div className="rounded-full bg-destructive/10 p-6">
          <svg
            className="h-12 w-12 text-destructive"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        </div>
        <div className="text-center space-y-2">
          <h3 className="font-semibold text-destructive">
            Preview Unavailable
          </h3>
          <p className="text-sm text-muted-foreground max-w-md">{error}</p>
        </div>
        {showDownloadButton && (
          <Button onClick={onDownload} className="gap-2">
            <Download className="h-4 w-4" />
            Download File Instead
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-2" : "space-y-4"}>
      {/* Controls */}
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/50 ${compact ? "p-2 sm:p-3" : "gap-4 p-4"}`}>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={goToPrevPage}
            disabled={currentPage === 1 || rendering || isTransitioning}
            className="gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <span className="text-sm font-medium">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={goToNextPage}
            disabled={
              currentPage === totalPages || rendering || isTransitioning
            }
            className="gap-2"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-label="Zoom out"
            onClick={zoomOut}
            disabled={zoom <= 0.5 || rendering || isTransitioning}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-sm font-medium min-w-15 text-center">
            {Math.round(scale * 100)}%
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-label="Zoom in"
            onClick={zoomIn}
            disabled={zoom >= 3 || rendering || isTransitioning}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>

        {showDownloadButton && (
          <Button onClick={onDownload} size="sm" className="gap-2">
            <Download className="h-4 w-4" />
            Download
          </Button>
        )}
      </div>

      {/* PDF Canvas with Smooth Fade Transition */}
      <style>{`
        @keyframes pageFadeOut {
          from {
            opacity: 1;
          }
          to {
            opacity: 0;
          }
        }
        @keyframes pageFadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
        .page-fade-out {
          animation: pageFadeOut 0.4s ease-in-out forwards;
        }
        .page-fade-in {
          animation: pageFadeIn 0.4s ease-in-out;
        }
        .pdf-container {
          min-height: ${compact ? "18rem" : "400px"};
        }
      `}</style>
      <div
        ref={containerRef}
        className={`relative w-full rounded-lg border-2 border-border/50 bg-muted/20 pdf-container overflow-auto ${
          compact ? "max-h-[80vh] min-h-[18rem]" : "min-h-[25rem]"
        }`}
      >
        <div
          className={`flex w-full min-w-0 ${
            compact ? "p-3" : "p-4 sm:p-8"
          }`}
        >
          <div
            className={`relative mx-auto shadow-2xl ${
              flipDirection === "forward" || flipDirection === "backward"
                ? "page-fade-out"
                : isTransitioning
                  ? "page-fade-in"
                  : ""
            }`}
            style={{
              transformStyle: "preserve-3d",
            }}
          >
            <canvas
              ref={canvasRef}
              className="block h-auto max-w-none"
              style={{
                opacity: rendering ? 0.3 : 1,
                backfaceVisibility: "hidden",
                transition: "opacity 0.2s ease",
              }}
            />
          </div>
        </div>
      </div>

      {/* Mobile-friendly page navigation */}
      <div className="flex items-center justify-center gap-2 sm:hidden">
        <Button
          variant="outline"
          size="icon"
          onClick={goToPrevPage}
          disabled={currentPage === 1 || rendering || isTransitioning}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium px-4">
          {currentPage} / {totalPages}
        </span>
        <Button
          variant="outline"
          size="icon"
          onClick={goToNextPage}
          disabled={currentPage === totalPages || rendering || isTransitioning}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
