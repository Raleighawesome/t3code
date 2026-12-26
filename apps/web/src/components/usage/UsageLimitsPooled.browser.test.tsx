import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import "./usagePopout.css";
import { render } from "../../../test/render";
import {
  deriveProviderInstanceEntries,
  resolveProviderInstanceInitials,
} from "~/providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { UsageLimitsPooled } from "./UsageLimitsPooled";

const now = Date.parse("2026-01-01T00:00:00.000Z");

function claude(instanceId: string, usedPercent: number, resetsAt: string): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", email: `${instanceId}@example.com` },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-01-01T00:00:00.000Z",
      windows: [
        {
          id: "seven_day",
          kind: "weekly",
          label: "Weekly",
          usedPercent,
          resetsAt,
          windowDurationMins: 7 * 24 * 60,
        },
      ],
    },
  };
}

it.each([
  ["default account resets first", "2026-01-03T00:00:00.000Z", "2026-01-07T00:00:00.000Z"],
  ["second account resets first", "2026-01-07T00:00:00.000Z", "2026-01-03T00:00:00.000Z"],
])("popover badges match the model picker when the %s", async (_, defaultReset, secondReset) => {
  const providers = [
    claude("claudeAgent", 88, defaultReset),
    claude("claudeAgent_2", 0, secondReset),
  ];
  const entries = deriveProviderInstanceEntries(providers);
  const [defaultBadge, secondBadge] = entries.map((entry) =>
    resolveProviderInstanceInitials(entry, entries),
  );
  expect(defaultBadge).not.toBe(secondBadge);

  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageLimitsPooled
        now={now}
        presentations={
          new Map([
            [
              EnvironmentId.make("primary"),
              { entry: { target: { label: "Local" } }, serverConfig: { providers } },
            ],
          ])
        }
      />
    </RegistryContext.Provider>,
  );

  const popoverBadge = async (segment: RegExp, left: string) => {
    await screen.getByRole("button", { name: segment }).first().hover();
    // The outgoing segment's panel stays mounted while the shared popover moves.
    const panel = () => page.getByRole("dialog").query()?.querySelector("[data-current]");
    await expect.poll(() => panel()?.textContent).toContain(left);
    return panel()?.querySelector("[aria-hidden]:not(svg)")?.textContent;
  };
  expect({
    default: await popoverBadge(/12% left/, "12%"),
    second: await popoverBadge(/100% left/, "100%"),
  }).toEqual({ default: defaultBadge, second: secondBadge });
});

it("keeps account details inside each provider when the Usage window changes width", async () => {
  const providers = [
    claude("claudeAgent", 88, "2026-01-03T00:00:00.000Z"),
    claude("claudeAgent_2", 0, "2026-01-07T00:00:00.000Z"),
    {
      ...claude("codex", 40, "2026-01-07T00:00:00.000Z"),
      driver: ProviderDriverKind.make("codex"),
      displayName: "Codex",
    },
  ];
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <div data-usage-part="popout">
        <div data-usage-part="body">
          <UsageLimitsPooled
            now={now}
            presentations={
              new Map([
                [
                  EnvironmentId.make("primary"),
                  { entry: { target: { label: "Local" } }, serverConfig: { providers } },
                ],
              ])
            }
          />
        </div>
      </div>
    </RegistryContext.Provider>,
  );
  const first = screen.getByRole("heading", { name: "Claude" }).element();
  const second = screen.getByRole("heading", { name: "Codex" }).element();
  for (const [width, height] of [
    [400, 360],
    [768, 500],
    [1100, 480],
    [1600, 900],
    [420, 900],
  ] as const) {
    await page.viewport(width, height);
    const a = first.getBoundingClientRect();
    const b = second.getBoundingClientRect();
    expect(a.top === b.top).toBe(width >= 1100);
    for (const provider of [first, second]) {
      const section = provider.closest("section")!;
      expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
      const markers = section.querySelectorAll('[data-usage-part="pace-marker"]');
      expect(markers.length).toBeGreaterThan(0);
      for (const marker of markers) {
        if (marker.clientHeight !== 20) continue;
        expect(marker.firstElementChild?.clientHeight).toBe(marker.clientHeight);
        const number = marker
          .closest("button")!
          .querySelector('[data-usage-part="segment-number"]')!;
        if (provider === second) expect(number.clientWidth).toBe(0);
        else {
          const label = number.getBoundingClientRect();
          const tick = marker.getBoundingClientRect();
          expect(label.right <= tick.left || label.left >= tick.right).toBe(true);
        }
      }
      for (const button of section.querySelectorAll("button")) {
        if (button.clientWidth)
          expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      }
    }
  }
});
