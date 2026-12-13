import { useEffect, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";

const DEFAULT_WIDTH = 360;
const DEFAULT_HEIGHT = 580;
const MIN_WIDTH = 320;
const MIN_HEIGHT = 320;
const MAX_WIDTH = 720;
const MAX_HEIGHT = 820;
const MINIMIZED_WIDTH = 190;
const MINIMIZED_HEIGHT = 54;
const CANVAS_INSET = 12;
const DEFAULT_RIGHT_GAP = 18;
const DEFAULT_BOTTOM_GAP = 82;
const RESIZE_STEP = 20;

type PopupBounds = { left: number; top: number; width: number; height: number };
type Interaction = {
  mode: "drag" | "resize";
  pointerId: number;
  startX: number;
  startY: number;
  origin: PopupBounds;
};

function canvasBoundsFor(canvasRef: RefObject<HTMLDivElement | null>): DOMRect {
  const canvas = canvasRef.current;
  return canvas?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
}

function popupBoundsFor(rect: DOMRect): PopupBounds {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function fitPopupToCanvas(
  bounds: PopupBounds,
  canvas: DOMRect,
  minimumWidth = MIN_WIDTH,
  minimumHeight = MIN_HEIGHT,
): PopupBounds {
  const availableWidth = Math.max(1, canvas.width - CANVAS_INSET * 2);
  const availableHeight = Math.max(1, canvas.height - CANVAS_INSET * 2);
  const maxWidth = Math.min(MAX_WIDTH, availableWidth);
  const maxHeight = Math.min(MAX_HEIGHT, availableHeight);
  const width = clamp(bounds.width, Math.min(minimumWidth, maxWidth), maxWidth);
  const height = clamp(bounds.height, Math.min(minimumHeight, maxHeight), maxHeight);

  return {
    left: clamp(bounds.left, canvas.left + CANVAS_INSET, canvas.right - CANVAS_INSET - width),
    top: clamp(bounds.top, canvas.top + CANVAS_INSET, canvas.bottom - CANVAS_INSET - height),
    width,
    height,
  };
}

function defaultPopupBounds(canvas: DOMRect): PopupBounds {
  return fitPopupToCanvas(
    {
      left: canvas.right - DEFAULT_WIDTH - DEFAULT_RIGHT_GAP,
      top: canvas.bottom - DEFAULT_HEIGHT - DEFAULT_BOTTOM_GAP,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
    },
    canvas,
  );
}

export type AssistantPopupControls = {
  isMinimized: boolean;
  popupRef: RefObject<HTMLElement | null>;
  style: CSSProperties | undefined;
  prepareToOpen: () => void;
  minimize: () => void;
  restore: () => void;
  onDragStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerEnd: (event: ReactPointerEvent<HTMLElement>) => void;
  onResizeKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
};

export function useAssistantPopupControls(canvasRef: RefObject<HTMLDivElement | null>): AssistantPopupControls {
  const popupRef = useRef<HTMLElement>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const expandedBoundsRef = useRef<PopupBounds | null>(null);
  const [bounds, setBounds] = useState<PopupBounds | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);

  const restore = () => {
    const current = popupRef.current?.getBoundingClientRect();
    const currentBounds = current ? popupBoundsFor(current) : bounds;
    if (!currentBounds) {
      setIsMinimized(false);
      return;
    }
    const saved = expandedBoundsRef.current ?? {
      ...currentBounds,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
    };
    const restored = fitPopupToCanvas(
      { ...saved, left: currentBounds.left, top: currentBounds.top },
      canvasBoundsFor(canvasRef),
    );
    expandedBoundsRef.current = restored;
    setBounds(restored);
    setIsMinimized(false);
  };

  const prepareToOpen = () => {
    if (isMinimized) {
      restore();
      return;
    }
    if (bounds) {
      return;
    }
    const initial = defaultPopupBounds(canvasBoundsFor(canvasRef));
    expandedBoundsRef.current = initial;
    setBounds(initial);
  };

  const minimize = () => {
    const current = popupRef.current?.getBoundingClientRect();
    if (!current) {
      return;
    }
    const canvas = canvasBoundsFor(canvasRef);
    const expanded = fitPopupToCanvas(popupBoundsFor(current), canvas);
    const minimized = fitPopupToCanvas(
      { ...expanded, width: MINIMIZED_WIDTH, height: MINIMIZED_HEIGHT },
      canvas,
      MINIMIZED_WIDTH,
      MINIMIZED_HEIGHT,
    );
    expandedBoundsRef.current = expanded;
    setBounds(minimized);
    setIsMinimized(true);
  };

  const startInteraction = <T extends HTMLElement>(mode: Interaction["mode"], event: ReactPointerEvent<T>) => {
    const popup = popupRef.current;
    if (!popup) {
      return;
    }
    const origin = fitPopupToCanvas(
      popupBoundsFor(popup.getBoundingClientRect()),
      canvasBoundsFor(canvasRef),
      isMinimized ? MINIMIZED_WIDTH : MIN_WIDTH,
      isMinimized ? MINIMIZED_HEIGHT : MIN_HEIGHT,
    );
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin,
    };
    setBounds(origin);
    if (mode === "drag" && isMinimized && expandedBoundsRef.current) {
      expandedBoundsRef.current = { ...expandedBoundsRef.current, left: origin.left, top: origin.top };
    }
  };

  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    if (target?.closest("button, input, textarea, select")) {
      return;
    }
    startInteraction("drag", event);
  };

  const onResizeStart = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isMinimized) {
      startInteraction("resize", event);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    const deltaX = event.clientX - interaction.startX;
    const deltaY = event.clientY - interaction.startY;
    const proposal =
      interaction.mode === "drag"
        ? { ...interaction.origin, left: interaction.origin.left + deltaX, top: interaction.origin.top + deltaY }
        : {
            ...interaction.origin,
            width: interaction.origin.width + deltaX,
            height: interaction.origin.height + deltaY,
          };
    const next = fitPopupToCanvas(
      proposal,
      canvasBoundsFor(canvasRef),
      isMinimized ? MINIMIZED_WIDTH : MIN_WIDTH,
      isMinimized ? MINIMIZED_HEIGHT : MIN_HEIGHT,
    );
    setBounds(next);
    if (interaction.mode === "resize" || !isMinimized) {
      expandedBoundsRef.current = next;
    } else if (expandedBoundsRef.current) {
      expandedBoundsRef.current = { ...expandedBoundsRef.current, left: next.left, top: next.top };
    }
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    if (interactionRef.current?.pointerId === event.pointerId) {
      interactionRef.current = null;
    }
  };

  const onResizeKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? RESIZE_STEP * 2 : RESIZE_STEP;
    const current = popupRef.current?.getBoundingClientRect();
    const currentBounds = current ? popupBoundsFor(current) : bounds;
    if (!currentBounds) {
      return;
    }
    const proposal = { ...currentBounds };
    if (event.key === "ArrowRight") {
      proposal.width += step;
    } else if (event.key === "ArrowLeft") {
      proposal.width -= step;
    } else if (event.key === "ArrowDown") {
      proposal.height += step;
    } else if (event.key === "ArrowUp") {
      proposal.height -= step;
    } else {
      return;
    }
    event.preventDefault();
    const next = fitPopupToCanvas(proposal, canvasBoundsFor(canvasRef));
    expandedBoundsRef.current = next;
    setBounds(next);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const rect = canvas.getBoundingClientRect();
      setBounds((current) =>
        current
          ? fitPopupToCanvas(
              current,
              rect,
              isMinimized ? MINIMIZED_WIDTH : MIN_WIDTH,
              isMinimized ? MINIMIZED_HEIGHT : MIN_HEIGHT,
            )
          : current,
      );
      if (expandedBoundsRef.current) {
        expandedBoundsRef.current = fitPopupToCanvas(expandedBoundsRef.current, rect);
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [canvasRef, isMinimized]);

  const style: CSSProperties | undefined = bounds
    ? { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height, right: "auto", bottom: "auto" }
    : undefined;

  return {
    isMinimized,
    popupRef,
    style,
    prepareToOpen,
    minimize,
    restore,
    onDragStart,
    onResizeStart,
    onPointerMove,
    onPointerEnd,
    onResizeKeyDown,
  };
}
