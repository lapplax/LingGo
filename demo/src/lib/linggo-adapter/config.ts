import {
  AGENT_CONFIG_SETTING_KEY,
  AGENT_PRICING_SETTING_KEY,
  createAgentConfigService,
  type ModelPricingRate,
} from '@/lib/linggo-core';
import { linggoStore } from './store';

export type CustomModelPricingMap = Record<string, ModelPricingRate>;

export const linggoConfigService = createAgentConfigService({
  isAvailable: () => linggoStore.isAvailable(),
  readRawConfig: async () => linggoStore.readKv(AGENT_CONFIG_SETTING_KEY),
  writeRawConfig: async (jsonValue: string) => {
    linggoStore.writeKv(AGENT_CONFIG_SETTING_KEY, jsonValue);
  },
});

export function readCustomPricingMap(): CustomModelPricingMap {
  const raw = linggoStore.readKv(AGENT_PRICING_SETTING_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as CustomModelPricingMap;
  } catch {
    return {};
  }
}

export function writeCustomPricingMap(map: CustomModelPricingMap): void {
  linggoStore.writeKv(AGENT_PRICING_SETTING_KEY, JSON.stringify(map));
}
