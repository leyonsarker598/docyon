"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowDown, Construction, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FacebookFetchErrorResponse } from "@/types/image";

interface FacebookCardProps {
  apiConfigured: boolean | null;
  isFetching: boolean;
  error: Omit<FacebookFetchErrorResponse, "success"> | null;
  onFetch: (url: string) => Promise<void>;
  onClearError: () => void;
  onFocusUpload: () => void;
}

function FacebookIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M24 12.073c0-6.627-5.373-12-12-12S0 5.446 0 12.073c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}

export function FacebookCard({
  apiConfigured,
  isFetching,
  error,
  onFetch,
  onClearError,
  onFocusUpload,
}: FacebookCardProps) {
  const [url, setUrl] = useState("");

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isFetching) return;
    await onFetch(url);
  };

  const handleUrlChange = (value: string) => {
    setUrl(value);
    if (error) onClearError();
  };

  return (
    <section
      aria-labelledby="facebook-card-heading"
      className="group/card relative flex flex-col overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-6 sm:p-7 shadow-sm shadow-zinc-900/[0.03] backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-300/90 hover:bg-white hover:shadow-md hover:shadow-zinc-900/[0.05]"
    >
      {/* Very subtle corner tint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-14 -top-14 h-36 w-36 rounded-full bg-teal-400/[0.05] blur-2xl"
      />

      <div className="relative mb-5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2c6cb0] to-teal-700 text-white shadow-xs">
            <FacebookIcon className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="facebook-card-heading"
              className="text-[17px] font-semibold tracking-tight text-zinc-900"
            >
              From Facebook Post
            </h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              Paste a public Facebook post link to extract its images.
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-zinc-200/90 bg-zinc-50 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
          Link
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-3" noValidate>
        <div className="flex-1">
          <label
            htmlFor="facebook-post-url"
            className="mb-1.5 block text-xs font-medium text-zinc-700"
          >
            Facebook post URL
          </label>
          <div className="relative">
            <input
              id="facebook-post-url"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="https://www.facebook.com/page/posts/..."
              disabled={isFetching}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "facebook-error-alert" : "facebook-api-note"}
              className={cn(
                "w-full rounded-xl border bg-zinc-50/60 px-3.5 py-2.5 pr-9 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:bg-white focus:outline-none focus:ring-2",
                error
                  ? "border-rose-300 focus:border-rose-400 focus:ring-rose-200"
                  : "border-zinc-200 focus:border-teal-600 focus:ring-teal-100/80"
              )}
            />
            {url && !isFetching && (
              <button
                type="button"
                onClick={() => handleUrlChange("")}
                aria-label="Clear Facebook URL"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-200/60 hover:text-zinc-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            role="note"
            className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200/70 bg-amber-50/60 px-3 py-2 text-xs leading-relaxed text-amber-900/85"
          >
            <Construction
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600/85"
              aria-hidden="true"
            />
            <span>
              <strong className="font-medium">Under construction:</strong>{" "}
              Direct Facebook post fetching is still being worked on. In the
              meantime, you can save the images and{" "}
              <button
                type="button"
                onClick={onFocusUpload}
                className="font-medium text-amber-900 underline decoration-amber-300 underline-offset-2 transition-colors hover:text-amber-950"
              >
                upload them manually
              </button>
              .
            </span>
          </div>

          {apiConfigured === false && !error && (
            <p
              id="facebook-api-note"
              className="mt-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-zinc-500"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500"
                aria-hidden="true"
              />
              <span>
                Requires official Meta Graph API credentials on the server. Not
                configured yet — you can{" "}
                <button
                  type="button"
                  onClick={onFocusUpload}
                  className="font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-900"
                >
                  upload images manually
                </button>
                .
              </span>
            </p>
          )}
        </div>

        {error && (
          <div
            id="facebook-error-alert"
            role="alert"
            className="rounded-xl border border-rose-200/90 bg-rose-50/70 p-3 text-xs leading-relaxed text-rose-900"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{error.error}</p>
                {error.suggestion && (
                  <p className="mt-1 text-rose-700">{error.suggestion}</p>
                )}
                <button
                  type="button"
                  onClick={onFocusUpload}
                  className="mt-2 inline-flex items-center gap-1 font-medium text-rose-800 underline decoration-rose-300 underline-offset-2 transition-colors hover:text-rose-950"
                >
                  Switch to Upload Images
                  <ArrowDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={isFetching || !url.trim()}
          className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-700 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-all hover:from-teal-800 hover:to-emerald-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-zinc-200 disabled:to-zinc-200 disabled:text-zinc-500 disabled:shadow-none"
        >
          {isFetching ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Fetching Images...</span>
            </>
          ) : (
            <span>Fetch Images</span>
          )}
        </button>
      </form>
    </section>
  );
}
