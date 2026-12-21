"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastMessage } from "@/types/image";
import { cn } from "@/lib/utils";

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === "error" ? "alert" : "status"}
          className={cn(
            "animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-white p-3.5 shadow-lg ring-1 ring-black/5",
            toast.type === "success" && "border-emerald-200",
            toast.type === "error" && "border-rose-200",
            toast.type === "warning" && "border-amber-200",
            toast.type === "info" && "border-zinc-200"
          )}
        >
          {toast.type === "success" && (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
          )}
          {toast.type === "error" && (
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
              aria-hidden="true"
            />
          )}
          {toast.type === "warning" && (
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
              aria-hidden="true"
            />
          )}
          {toast.type === "info" && (
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-zinc-600"
              aria-hidden="true"
            />
          )}

          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-zinc-900">{toast.title}</p>
            {toast.description && (
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
                {toast.description}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            className="shrink-0 rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
