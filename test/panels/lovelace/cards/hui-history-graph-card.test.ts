import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiContext,
  configContext,
  connectionContext,
  internationalizationContext,
} from "../../../../src/data/context";
import "../../../../src/panels/lovelace/cards/hui-history-graph-card";
import type { HuiHistoryGraphCard } from "../../../../src/panels/lovelace/cards/hui-history-graph-card";
import type { HistoryGraphCardConfig } from "../../../../src/panels/lovelace/cards/types";
import type { LovelaceCard } from "../../../../src/panels/lovelace/types";
import type {
  HomeAssistantApi,
  HomeAssistantConfig,
  HomeAssistantConnection,
  HomeAssistantInternationalization,
} from "../../../../src/types";

// getCardSize() decides which masonry column the cards after the history
// graph go to, so the title has to add to the rows of the entities.

// Bundler-defined globals the card's import graph reads at eval time.
vi.hoisted(() => {
  Object.assign(globalThis, {
    __STATIC_PATH__: "/",
    __HASS_URL__: "",
    __BUILD__: "modern",
    __VERSION__: "test",
    __BACKWARDS_COMPAT__: false,
    __SUPERVISOR__: false,
    __NAMESPACE__: "frontend",
  });
});

const ENTITIES = ["sensor.living_room", "sensor.kitchen", "sensor.bedroom"];

const cardSize = (config: Partial<HistoryGraphCardConfig>) => {
  const card = document.createElement("hui-history-graph-card") as LovelaceCard;
  card.setConfig({
    type: "history-graph",
    entities: ENTITIES,
    ...config,
  });
  return card.getCardSize();
};

describe("hui-history-graph-card getCardSize", () => {
  it("gives each entity 2 rows", () => {
    expect(cardSize({})).toBe(6);
  });

  it("adds 2 rows for the title", () => {
    expect(cardSize({ title: "Temperatures" })).toBe(8);
  });

  it("adds the title to a single entity", () => {
    expect(
      cardSize({ title: "Temperature", entities: ["sensor.living_room"] })
    ).toBe(4);
  });
});

// The chart and the history stream go back hours_to_show of elapsed time, so
// the History link and the statistics request must too, also for fractional
// hours and on days with a DST change.
describe("hui-history-graph-card time window", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const mount = async (hoursToShow: number, now: string) => {
    vi.stubEnv("TZ", "Europe/Madrid");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    const callWS = vi.fn().mockResolvedValue({});
    const host = document.createElement("div");
    new ContextProvider(host, {
      context: internationalizationContext,
      initialValue: {
        localize: (key: string) => key,
      } as unknown as HomeAssistantInternationalization,
    });
    new ContextProvider(host, {
      context: configContext,
      initialValue: {
        config: { components: ["history"] },
      } as unknown as HomeAssistantConfig,
    });
    new ContextProvider(host, {
      context: connectionContext,
      initialValue: {
        connection: {
          subscribeMessage: vi.fn().mockResolvedValue(vi.fn()),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      } as unknown as HomeAssistantConnection,
    });
    new ContextProvider(host, {
      context: apiContext,
      initialValue: { callWS } as unknown as HomeAssistantApi,
    });
    const card = document.createElement(
      "hui-history-graph-card"
    ) as HuiHistoryGraphCard;
    card.setConfig({
      type: "history-graph",
      title: "Temperature",
      entities: ENTITIES,
      hours_to_show: hoursToShow,
    });
    host.append(card);
    document.body.append(host);
    await card.updateComplete;
    const link = card.shadowRoot!.querySelector("a")!;
    return {
      linkStart: new URL(link.href).searchParams.get("start_date"),
      callWS,
    };
  };

  it.each([
    [0.5, "2026-01-01T12:45:00Z", "2026-01-01T12:15:00.000Z"],
    [0.5, "2025-12-31T23:30:00Z", "2025-12-31T23:00:00.000Z"],
    [1.25, "2026-01-01T12:45:00Z", "2026-01-01T11:30:00.000Z"],
    [24, "2026-03-29T12:00:00Z", "2026-03-28T12:00:00.000Z"],
    [24, "2026-10-25T12:00:00Z", "2026-10-24T12:00:00.000Z"],
  ] as const)(
    "links to the last %s hours at %s",
    async (hoursToShow, now, start) => {
      const { linkStart } = await mount(hoursToShow, now);
      expect(linkStart).toBe(start);
    }
  );

  it.each([
    [1.25, "2026-01-01T12:45:00Z", "2026-01-01T10:30:00.000Z"],
    [24, "2026-03-29T12:00:00Z", "2026-03-28T11:00:00.000Z"],
    [24, "2026-10-25T12:00:00Z", "2026-10-24T11:00:00.000Z"],
  ] as const)(
    "fetches statistics for the last %s hours plus one at %s",
    async (hoursToShow, now, start) => {
      const { callWS } = await mount(hoursToShow, now);
      expect(callWS).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "recorder/statistics_during_period",
          start_time: start,
          end_time: new Date(now).toISOString(),
        })
      );
    }
  );
});
