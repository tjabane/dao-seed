import type { DynamicStructuredTool } from "@langchain/core/tools";
import { tool } from "langchain";
import { z } from "zod";

export type AgentTool = DynamicStructuredTool;

export interface WeatherReport {
  city: string;
  condition: string;
  temperatureCelsius: number;
  humidityPercent: number;
}

const MOCK_WEATHER_BY_CITY: Record<string, WeatherReport> = {
  london: {
    city: "London",
    condition: "Overcast",
    temperatureCelsius: 11,
    humidityPercent: 78,
  },
  tokyo: {
    city: "Tokyo",
    condition: "Clear",
    temperatureCelsius: 16,
    humidityPercent: 52,
  },
  "new york": {
    city: "New York",
    condition: "Partly cloudy",
    temperatureCelsius: 8,
    humidityPercent: 60,
  },
  "cape town": {
    city: "Cape Town",
    condition: "Sunny and breezy",
    temperatureCelsius: 24,
    humidityPercent: 48,
  },
};

export function createTools(): AgentTool[] {
  const getWeatherTool: AgentTool = tool(
    async ({ city }): Promise<string> => {
      const normalizedCity: string = city.trim().toLowerCase();
      const weatherReport: WeatherReport = MOCK_WEATHER_BY_CITY[
        normalizedCity
      ] ?? {
        city: city.trim(),
        condition: "Partly cloudy",
        temperatureCelsius: 20,
        humidityPercent: 55,
      };
      return JSON.stringify(weatherReport);
    },
    {
      name: "get_weather",
      description: "Get the current weather for a given city.",
      schema: z.object({
        city: z.string().min(1).describe("The city name (e.g. London, Tokyo)."),
      }),
    }
  );

  return [getWeatherTool];
}
