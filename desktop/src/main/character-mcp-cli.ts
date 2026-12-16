import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { parseArgs } from "node:util";
import { createCharacterMcp } from "./character-mcp";

async function main() {
  const { values } = parseArgs({ options: { save: { type: "string" }, character: { type: "string" },
    realm: { type: "string" }, "allow-inventory": { type: "boolean" } } });
  if (!values.save || !values.character || !values.realm || values["allow-inventory"] !== true) {
    throw new Error("Use --save <absolute Everloot.lua path> --character <name> --realm <realm> --allow-inventory.");
  }
  const server = await createCharacterMcp(values.save, values.character, values.realm);
  await server.connect(new StdioServerTransport());
}

void main().catch(() => {
  // Keep stdout reserved for JSON-RPC and avoid printing local paths or parser input.
  process.stderr.write("Could not start Everloot character MCP. Check the selected Everloot.lua file, the exact name and realm, and --allow-inventory.\n");
  process.exitCode = 1;
});
