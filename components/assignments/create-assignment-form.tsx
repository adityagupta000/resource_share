// Example: components/assignments/create-assignment-form.tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { fetchWithCSRF } from "@/lib/csrf";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CreateAssignmentForm() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: "",
    due_date: "",
    priority: "medium",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      // ✅ Use fetchWithCSRF instead of regular fetch
      const response = await fetchWithCSRF("/api/assignments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to create assignment");
      }

      router.push("/assignments");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <Input
          type="text"
          placeholder="Assignment title"
          value={formData.title}
          onChange={(e) => setFormData({ ...formData, title: e.target.value })}
          required
        />
      </div>

      <div>
        <Input
          type="datetime-local"
          value={formData.due_date}
          onChange={(e) =>
            setFormData({ ...formData, due_date: e.target.value })
          }
          required
        />
      </div>

      {error && <div className="text-sm text-destructive">{error}</div>}

      <Button type="submit" disabled={loading}>
        {loading ? "Creating..." : "Create Assignment"}
      </Button>
    </form>
  );
}

// ============================================
// Alternative: Create a custom hook
// ============================================

import { useCallback } from "react";

export function useCSRFFetch() {
  const csrfFetch = useCallback(
    async <T = any,>(url: string, options: RequestInit = {}): Promise<T> => {
      const response = await fetchWithCSRF(url, options);

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Request failed");
      }

      return response.json();
    },
    []
  );

  return csrfFetch;
}

// Usage in component:
export function ExampleComponent() {
  const csrfFetch = useCSRFFetch();

  const handleDelete = async (id: string) => {
    try {
      await csrfFetch(`/api/assignments/${id}`, {
        method: "DELETE",
      });
      // Handle success
    } catch (error) {
      // Handle error
    }
  };

  return <button onClick={() => handleDelete("123")}>Delete</button>;
}
