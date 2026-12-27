import { useEffect, useRef } from "react";

export type AssistantWorkingOverlayProps = {
  targetNodeIds?: ReadonlyArray<string> | null;
  workingLabel: string;
};

type OverlayRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function AssistantWorkingOverlay({ targetNodeIds, workingLabel }: AssistantWorkingOverlayProps) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const blurLayerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const targetIdsRef = useRef(targetNodeIds);

  useEffect(() => {
    targetIdsRef.current = targetNodeIds;
  }, [targetNodeIds]);

  useEffect(() => {
    const workspace = workspaceRef.current?.parentElement;
    const blurLayer = blurLayerRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!workspace || !blurLayer || !canvas || !context) {
      return;
    }

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionPreference.matches;
    let frame = 0;
    let startedAt = performance.now();
    const blurRegions: Array<HTMLDivElement> = [];

    const getRegions = (workspaceRect: DOMRect): Array<OverlayRegion> => {
      const nodeElements = Array.from(workspace.querySelectorAll<HTMLElement>(".react-flow__node[data-id]"));
      if (!nodeElements.length) {
        return [{ x: 0, y: 0, width: workspaceRect.width, height: workspaceRect.height }];
      }

      const targetIds = targetIdsRef.current;
      const targets = targetIds?.length
        ? nodeElements.filter((element) => targetIds.includes(element.dataset.id ?? ""))
        : nodeElements;
      const selectedElements = targets.length ? targets : nodeElements;
      const rects = selectedElements.map((element) => element.getBoundingClientRect());

      if (!targetIds?.length) {
        workspace.querySelectorAll<HTMLElement>(".edge-label").forEach((element) => {
          rects.push(element.getBoundingClientRect());
        });
      }

      if (targetIds?.length && targets.length) {
        return rects.map((rect) => ({
          x: rect.left - workspaceRect.left - 4,
          y: rect.top - workspaceRect.top - 4,
          width: rect.width + 8,
          height: rect.height + 8,
        }));
      }

      const left = Math.min(...rects.map((rect) => rect.left)) - workspaceRect.left - 6;
      const top = Math.min(...rects.map((rect) => rect.top)) - workspaceRect.top - 6;
      const right = Math.max(...rects.map((rect) => rect.right)) - workspaceRect.left + 6;
      const bottom = Math.max(...rects.map((rect) => rect.bottom)) - workspaceRect.top + 6;
      return [{ x: left, y: top, width: right - left, height: bottom - top }];
    };

    const draw = (timestamp: number) => {
      const workspaceRect = workspace.getBoundingClientRect();
      const { width, height } = workspaceRect;
      if (width <= 0 || height <= 0) {
        if (!reducedMotion) {
          frame = requestAnimationFrame(draw);
        }
        return;
      }

      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * pixelRatio);
      const pixelHeight = Math.round(height * pixelRatio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, width, height);

      const elapsed = reducedMotion ? 0 : (timestamp - startedAt) / 1000;
      const regions = getRegions(workspaceRect);
      const style = window.getComputedStyle(workspaceRef.current ?? workspace);
      const dotColor = style.color;
      const spacing = 22;
      const chip = chipRef.current;
      if (chip && regions.length) {
        const left = Math.min(...regions.map((region) => region.x));
        const top = Math.min(...regions.map((region) => region.y));
        const right = Math.max(...regions.map((region) => region.x + region.width));
        const bottom = Math.max(...regions.map((region) => region.y + region.height));
        const centerX = `${(left + right) / 2}px`;
        const centerY = `${(top + bottom) / 2}px`;
        if (chip.style.left !== centerX) {
          chip.style.left = centerX;
        }
        if (chip.style.top !== centerY) {
          chip.style.top = centerY;
        }
      }

      while (blurRegions.length < regions.length) {
        const region = document.createElement("div");
        region.className = "absolute rounded-sm bg-white/15 backdrop-blur-[4px] dark:bg-black/15";
        blurLayer.append(region);
        blurRegions.push(region);
      }
      while (blurRegions.length > regions.length) {
        blurRegions.pop()?.remove();
      }

      regions.forEach((region, index) => {
        const right = region.x + region.width;
        const bottom = region.y + region.height;
        const blurRegion = blurRegions[index];
        if (blurRegion) {
          blurRegion.style.left = `${region.x}px`;
          blurRegion.style.top = `${region.y}px`;
          blurRegion.style.width = `${region.width}px`;
          blurRegion.style.height = `${region.height}px`;
        }

        context.save();
        context.beginPath();
        context.rect(region.x, region.y, region.width, region.height);
        context.clip();

        const sigma = Math.max(28, Math.min(region.width, region.height) * 0.2);
        const centers = [
          {
            x: region.x + region.width * (0.52 + 0.32 * Math.sin(elapsed * 0.85)),
            y: region.y + region.height * (0.48 + 0.34 * Math.cos(elapsed * 0.68)),
            strength: 0.95,
          },
          {
            x: region.x + region.width * (0.46 + 0.35 * Math.sin(elapsed * 0.68 + 2.1)),
            y: region.y + region.height * (0.52 + 0.36 * Math.cos(elapsed * 0.82 + 1.4)),
            strength: 0.82,
          },
          {
            x: region.x + region.width * (0.5 + 0.37 * Math.cos(elapsed * 0.58 + 3.2)),
            y: region.y + region.height * (0.5 + 0.39 * Math.sin(elapsed * 0.72 + 2.5)),
            strength: 0.72,
          },
        ];
        const firstX = Math.floor(region.x / spacing) * spacing;
        const firstY = Math.floor(region.y / spacing) * spacing;

        for (let y = firstY; y < bottom; y += spacing) {
          for (let x = firstX; x < right; x += spacing) {
            let intensity = 0;
            for (const center of centers) {
              const dx = x - center.x;
              const dy = y - center.y;
              const gaussian = center.strength * Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
              intensity = 1 - (1 - intensity) * (1 - gaussian);
            }

            context.beginPath();
            context.arc(x, y, 0.75 + intensity * 2.2, 0, Math.PI * 2);
            context.globalAlpha = 0.16 + intensity * 0.84;
            context.fillStyle = dotColor;
            context.fill();
          }
        }

        context.restore();
      });

      if (!reducedMotion) {
        frame = requestAnimationFrame(draw);
      }
    };

    const drawStatic = () => {
      if (reducedMotion) {
        draw(performance.now());
      }
    };

    const handleMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      startedAt = performance.now();
      if (reducedMotion) {
        draw(startedAt);
      } else {
        frame = requestAnimationFrame(draw);
      }
    };

    const resizeObserver = new ResizeObserver(drawStatic);
    resizeObserver.observe(workspace);
    const viewport = workspace.querySelector(".react-flow__viewport");
    if (viewport) {
      resizeObserver.observe(viewport);
    }
    const observeDiagramNodes = () => {
      workspace.querySelectorAll<HTMLElement>(".react-flow__node[data-id]").forEach((element) => {
        resizeObserver.observe(element);
      });
    };
    observeDiagramNodes();
    const mutationObserver = new MutationObserver(() => {
      observeDiagramNodes();
      drawStatic();
    });
    if (viewport) {
      mutationObserver.observe(viewport, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ["style"],
      });
    }
    mutationObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    motionPreference.addEventListener("change", handleMotionPreferenceChange);
    frame = requestAnimationFrame(draw);

    return () => {
      if (frame) {
        cancelAnimationFrame(frame);
      }
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      motionPreference.removeEventListener("change", handleMotionPreferenceChange);
    };
  }, []);

  return (
    <div
      ref={workspaceRef}
      className="pointer-events-none absolute inset-0 z-[10] overflow-hidden bg-transparent text-ui-teal-840 dark:text-ui-teal-510 [.canvas-stage.exporting_&]:hidden"
      role="status"
      aria-live="polite"
    >
      <div ref={blurLayerRef} className="absolute inset-0" aria-hidden="true" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      <span
        ref={chipRef}
        className="absolute z-[1] -translate-x-1/2 -translate-y-1/2 rounded-full border border-ui-teal-240 bg-white/75 px-3 py-1.5 text-[11px] font-semibold text-ui-teal-840 shadow-sm backdrop-blur-md dark:border-(--border-subtle) dark:bg-black/65 dark:text-ui-teal-510"
      >
        {workingLabel}
      </span>
    </div>
  );
}
