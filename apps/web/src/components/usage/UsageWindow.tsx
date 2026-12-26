import { useMatches, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { OwnerWindowContext } from "../../lib/ownerWindow";
import { openDesktopPopout } from "../../threadPopoutStore";
import { useCloseAppModal } from "../sidebar/mainAppLocation";
import { PortalContainerContext } from "../ui/portal-container";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";

import { rememberUsageWindow } from "./usageWindowBounds";

const UsagePage = lazy(async () => ({ default: (await import("./UsagePage")).UsagePage }));
export type Surface = NonNullable<Awaited<ReturnType<typeof openDesktopPopout>>>;

export function UsageWindow() {
  const gt = useGT();
  const onRoute = useMatches({
    select: (matches) => matches.some((match) => match.routeId === "/_chat/usage"),
  });
  const [surface, setSurface] = useState<Surface | null>(null);
  const closeModal = useCloseAppModal();
  if (!onRoute && !surface) return null;
  return (
    <Suspense fallback={null}>
      <UsagePage surface={surface} onSurfaceChange={setSurface} />
      {onRoute && surface ? (
        <AppRouteModal label={gt`Usage`}>
          <div className="flex justify-end">
            <AppRouteModalClose />
          </div>
          <div className="flex flex-1 items-center justify-center gap-2">
            <Button onClick={() => setSurface(null)}>
              <T>Bring back here</T>
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                void window.desktopBridge?.revealThreadPopout(surface.name);
                void closeModal();
              }}
            >
              <T>Show window</T>
            </Button>
          </div>
        </AppRouteModal>
      ) : null}
    </Suspense>
  );
}

export function useUsageWindow(surface: Surface | null, onChange: (next: Surface | null) => void) {
  const gt = useGT();
  const closeModal = useCloseAppModal();
  const navigate = useNavigate();
  const pending = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- close pending and active native windows as the Usage view leaves
  useEffect(() => {
    const stopTracking = surface && rememberUsageWindow(surface.window);
    const closed = () => onChange(null);
    surface?.window.addEventListener("pagehide", closed);
    return () => {
      stopTracking?.();
      pending.current?.abort();
      surface?.window.removeEventListener("pagehide", closed);
      surface?.stopMirroringStyles();
      surface?.window.close();
    };
  }, [surface, onChange]);

  function detach() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    void prepareWindow(controller).then(
      (child) => {
        pending.current = null;
        if (!child || controller.signal.aborted) return;
        onChange(child);
        void closeModal();
      },
      () => {
        pending.current = null;
        if (controller.signal.aborted) return;
        toastManager.add({
          type: "error",
          title: gt`Pop out into window`,
          description: gt`Failed`,
        });
      },
    );
  }

  async function bringBack() {
    await navigate({ to: "/usage" });
    onChange(null);
    void window.desktopBridge?.revealWindow();
  }
  return { detach, bringBack };
}

async function prepareWindow(controller: AbortController) {
  const child = await openDesktopPopout(controller.signal);
  if (!child) return null;
  const cancel = () => controller.abort();
  const dispose = () => {
    child.stopMirroringStyles();
    child.window.close();
  };
  if (controller.signal.aborted || child.window.closed) {
    dispose();
    return null;
  }
  child.window.addEventListener("pagehide", cancel, { once: true });
  await Promise.race([
    child.ready,
    new Promise<void>((resolve) => {
      controller.signal.addEventListener(
        "abort",
        () => {
          dispose();
          resolve();
        },
        { once: true },
      );
    }),
  ]);
  child.window.removeEventListener("pagehide", cancel);
  return controller.signal.aborted ? null : child;
}

export function usagePortal(surface: Surface, children: React.ReactNode) {
  return createPortal(
    <OwnerWindowContext value={surface.window}>
      <PortalContainerContext value={surface.popups}>
        <SharedTooltipProvider>
          <div
            data-usage-part="popout"
            className="flex h-dvh flex-col bg-background text-foreground"
          >
            {children}
          </div>
        </SharedTooltipProvider>
      </PortalContainerContext>
    </OwnerWindowContext>,
    surface.chat,
  );
}
