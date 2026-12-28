#!/usr/bin/env bun

import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import type { z } from "zod";
import { config } from "../../config";
import { createQStashClient } from "../../http";
import type { CustomTool } from "../../tool";
import { qstashTools } from "./qstash";
import { workflowTools } from "./workflow";
import { clearTokenCache } from "./utils";

/**
 * Offline checks of where QStash requests go and which token they carry.
 */

const tools = { ...qstashTools, ...workflowTools } as Record<string, CustomTool<any>>;
const regionTools = Object.entries(tools).filter(([_, tool]) => tool.inputSchema);

const EU_USER = { region: "eu-central-1", token: "eu-token", read_only_token: "eu-ro-token" };
const CUSTOM_CREDS = { url: "https://example.com", token: "custom-token" };

let fetchSpy: ReturnType<typeof spyOn>;
let requests: { url: string; authorization: string }[] = [];
let users: (typeof EU_USER)[] = [];
let originalReadonly: boolean;

beforeEach(() => {
  requests = [];
  users = [EU_USER];
  originalReadonly = config.readonly;
  config.readonly = false;
  clearTokenCache();

  const mockFetch = Object.assign(
    async (input: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      const headers = init?.headers as Record<string, string>;
      requests.push({ url, authorization: headers.Authorization });
      return Response.json(url.endsWith("/v2/qstash/users") ? users : { messages: [], runs: [] });
    },
    { preconnect: () => {} }
  );
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(mockFetch);
});

afterEach(() => {
  fetchSpy.mockRestore();
  config.readonly = originalReadonly;
  clearTokenCache();
});

describe("qstash_creds input", () => {
  it.each(regionTools)("%s does not have it", (_name, tool) => {
    const { shape } = tool.inputSchema as z.ZodObject;
    expect(shape).toHaveProperty("region");
    expect(shape).not.toHaveProperty("qstash_creds");
  });

  it.each(["qstash_logs_list", "qstash_dlq_list", "workflow_logs_list", "workflow_dlq_list"])(
    "%s ignores it and uses the region",
    async (name) => {
      const tool = tools[name];
      await tool.handler(tool.inputSchema!.parse({ qstash_creds: CUSTOM_CREDS }));

      expect(requests).toHaveLength(2);
      expect(requests[0].url).toBe("https://api.upstash.com/v2/qstash/users");
      expect(requests[1].url).toStartWith("https://qstash-eu-central-1.upstash.io/v2/");
      expect(requests[1].url).not.toContain("qstash_creds");
      expect(requests[1].authorization).toBe("Bearer eu-token");
    }
  );
});

describe("empty QStash token", () => {
  it("createQStashClient throws", () => {
    expect(() => createQStashClient({ token: "" })).toThrow("QStash token is empty");
    expect(requests).toHaveLength(0);
  });

  it("a tool call sends no request to QStash", async () => {
    users = [{ ...EU_USER, token: "" }];
    const tool = tools.qstash_logs_list;

    await expect(tool.handler(tool.inputSchema!.parse({}))).rejects.toThrow(
      /No QStash token available/
    );
    expect(requests.map((r) => r.url)).toEqual(["https://api.upstash.com/v2/qstash/users"]);
  });
});
