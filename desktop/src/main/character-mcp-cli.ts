import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { createCharacterMcp } from "./character-mcp";

const USAGE = "Use --save <absolute Everloot.lua path> --character <name> --realm <realm> and at least one of --allow-character "
  + "and --allow-inventory. --addons <absolute Interface/AddOns path> is optional.";

async function main() {
  const { values } = parseArgs({ options: { save: { type: "string" }, character: { type: "string" }, realm: { type: "string" },
    "allow-character": { type: "boolean" }, "allow-inventory": { type: "boolean" }, addons: { type: "string" } } });
  const parts = { character: values["allow-character"] === true, inventory: values["allow-inventory"] === true };
  if (!values.save || !values.character || !values.realm || (!parts.character && !parts.inventory)
    || (values.addons !== undefined && !isAbsolute(values.addons))) throw new Error(USAGE);
  const server = await createCharacterMcp(values.save, values.character, values.realm, { parts, addonsDir: values.addons });
  await server.connect(new StdioServerTransport());
}

void main().catch(() => {
  // Keep stdout reserved for JSON-RPC and avoid printing local paths or parser input.
  process.stderr.write(`Could not start Everloot character MCP. Check the selected Everloot.lua file, the exact name and realm, and the flags. ${USAGE}\n`);
  process.exitCode = 1;
});
