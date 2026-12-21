"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import type { Object3DAnnotation } from "@/types/annotations";
import { STEM_3D_OPTIONS, drawStem3DObject } from "@/lib/stem-3d-renderer";
import { cn } from "@/lib/utils";

interface Stem3DRotateModalProps {
  object: Object3DAnnotation;
  onUpdate: (patch: Partial<Object3DAnnotation>) => void;
  onClose: () => void;
}

export function Stem3DRotateModal({
  object,
  onUpdate,
  onClose,
}: Stem3DRotateModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origRotX: number;
    origRotY: number;
  } | null>(null);

  const label =
    STEM_3D_OPTIONS.find((s) => s.value === object.shape)?.label ?? "3D Object";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 280;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    drawStem3DObject(
      ctx,
      {
        ...object,
        position: { x: 0.08, y: 0.08 },
        width: 0.84,
        height: 0.84,
      },
      size,
      size,
      1.2
    );
  }, [object]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRotX: object.rotX,
      origRotY: object.rotY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const wrap = (deg: number) => {
      let r = Math.round(deg) % 360;
      if (r > 180) r -= 360;
      if (r < -180) r += 360;
      return r;
    };
    onUpdate({
      rotY: wrap(drag.origRotY + dx * 0.7),
      rotX: wrap(drag.origRotX - dy * 0.7),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Rotate ${label}`}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200/80 bg-[#f8faf9] px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              3D Controls — {label}
            </h3>
            <p className="text-[11px] text-zinc-500">
              Drag the model to orbit freely in 3D space
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D controls"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-4">
          <div className="flex items-center justify-center rounded-xl border border-zinc-200/80 bg-[#f8faf9] py-2">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ width: 280, height: 280 }}
              className="cursor-grab touch-none active:cursor-grabbing"
            />
          </div>

          <div className="flex flex-col gap-2 text-xs">
            {(
              [
                { key: "rotX", label: "Tilt (X)" },
                { key: "rotY", label: "Turn (Y)" },
                { key: "rotZ", label: "Roll (Z)" },
              ] as const
            ).map(({ key, label: axisLabel }) => (
              <label key={key} className="flex items-center justify-between gap-2">
                <span className="w-16 text-zinc-500">{axisLabel}</span>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={Math.round(object[key])}
                  onChange={(e) => onUpdate({ [key]: Number(e.target.value) })}
                  className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                />
                <span className="w-10 text-right tabular-nums text-zinc-700">
                  {Math.round(object[key])}°
                </span>
              </label>
            ))}

            <label className="flex items-center justify-between gap-2">
              <span className="w-16 text-zinc-500">Opacity</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round((object.opacity ?? 1) * 100)}
                onChange={(e) =>
                  onUpdate({ opacity: Number(e.target.value) / 100 })
                }
                className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
              />
              <span className="w-10 text-right tabular-nums text-zinc-700">
                {Math.round((object.opacity ?? 1) * 100)}%
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
            <div className="flex items-center gap-1.5">
              {object.shape !== "axes" && (
                <>
                  <button
                    type="button"
                    aria-pressed={Boolean(object.wireframe)}
                    onClick={() => onUpdate({ wireframe: !object.wireframe })}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      object.wireframe
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                    )}
                  >
                    Wireframe
                  </button>
                  <button
                    type="button"
                    aria-pressed={Boolean(object.showHiddenEdges)}
                    onClick={() =>
                      onUpdate({ showHiddenEdges: !object.showHiddenEdges })
                    }
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      object.showHiddenEdges
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                    )}
                  >
                    Back edges
                  </button>
                  <input
                    type="color"
                    value={object.color || "#0f766e"}
                    onChange={(e) => onUpdate({ color: e.target.value })}
                    aria-label="3D object color"
                    className="h-6 w-7 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                  />
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdate({ rotX: 22, rotY: -32, rotZ: 0 })}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-700 px-3 text-[11px] font-medium text-white hover:bg-emerald-800"
              >
                <Check className="h-3 w-3" />
                <span>Done</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
