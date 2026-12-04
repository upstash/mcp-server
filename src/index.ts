#!/usr/bin/env node

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { Command } from "commander";
// eslint-disable-next-line unicorn/prefer-node-protocol
import path from "node:path";
import { createServerInstance } from "./server.js";
import { config } from "./config";
import { testBoxConnection, testConnection } from "./test-connection";
import { initDebugLog } from "./log";
import "dotenv/config";

/**
 * Last version of the MCP server required "run" command to be used.
 * This is a backwards compatibility fix to allow the MCP server to be used with the old command.
 */

// Handle legacy 'run' command format before parsing
let argv = process.argv.slice(2);

// Check for legacy format and transform it to the new format
if (argv.length >= 3 && argv[0] === "run") {
  argv = ["--email", argv[1], "--api-key", argv[2], ...argv.slice(3)];
}

const program = new Command()
  .option("--email <email>", "Upstash email")
  .option("--api-key <key>", "Upstash API key")
  .option("--box-api-key <key>", "Upstash Box API key (optional)")
  .option("--debug", "Enable debug mode")
  .option("--disable-telemetry", "Disable telemetry headers sent to Upstash APIs")
  .option("--upload-root <path...>", "Restrict box_upload to these directories (optional)")
  // Let other wrappers pass through extra flags, including the removed
  // --transport and --port, so older configs that pass them still start.
  .allowUnknownOption()
  .allowExcessArguments();

program.parse(argv, { from: "user" });

const cliOptions = program.opts<{
  email?: string;
  apiKey?: string;
  boxApiKey?: string;
  debug?: boolean;
  disableTelemetry?: boolean;
  uploadRoot?: string[];
}>();

export const DEBUG = cliOptions.debug ?? false;

if (DEBUG) {
  initDebugLog(new URL("../", import.meta.url).pathname);
}

async function main() {
  // Get credentials from CLI options or environment
  const email = cliOptions.email || process.env.UPSTASH_EMAIL;
  const apiKey = cliOptions.apiKey || process.env.UPSTASH_API_KEY;
  const boxApiKey = cliOptions.boxApiKey || process.env.UPSTASH_BOX_API_KEY || "";

  // Box is a separate credential on a separate API, so a Box-only customer may
  // have no account key at all. Requiring one would block them from a server
  // whose Box tools never touch the account API.
  const hasAccountKey = Boolean(email && apiKey);

  if (!hasAccountKey && !boxApiKey) {
    console.error(
      "Missing required credentials. Provide --email and --api-key (or set UPSTASH_EMAIL and UPSTASH_API_KEY) for Redis, QStash and Workflow tools, or --box-api-key alone to use only the Upstash Box tools."
    );
    process.exit(1);
  }

  // Set config
  config.email = email ?? "";
  config.apiKey = apiKey ?? "";
  config.boxApiKey = boxApiKey;
  config.disableTelemetry = cliOptions.disableTelemetry ?? false;
  config.uploadRoots = (cliOptions.uploadRoot ?? []).map((root) => path.resolve(root));

  // Each credential is checked against its own API, independently of the other.
  if (hasAccountKey) await testConnection();
  if (boxApiKey) await testBoxConnection();

  // Stdio transport - stateless by nature
  serveStdio(() => createServerInstance(), {
    onerror: (error) => console.error("MCP stdio error:", error),
  });
  console.error("Upstash MCP Server running on stdio");
}

// eslint-disable-next-line unicorn/prefer-top-level-await
main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
