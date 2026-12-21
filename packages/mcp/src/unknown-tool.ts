/**
 * A tools/call naming a tool this server does not have is a protocol error
 * (JSON-RPC -32602, the spec's own example), not a tool result: it is what
 * tells a client its tool list is stale. The SDK answers it as an isError
 * result, so this puts a name check in front of the SDK's own handler.
 */
import { CallToolRequestSchema, ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";

type Handler = (request: unknown, extra: unknown) => Promise<unknown>;

type LowLevel = {
  _requestHandlers: Map<string, Handler>;
  setRequestHandler(schema: typeof CallToolRequestSchema, handler: (request: { params: { name: string } }, extra: unknown) => unknown): void;
};

/**
 * Call after every tool is registered. `known` is read on each call. Typed
 * loosely because the app and the package can resolve two copies of the SDK.
 */
export function refuseUnknownTools(
  server: { server: unknown },
  known: (name: string) => boolean,
  /** A former name still answered, though not listed: its result, or undefined when the name is not one. */
  legacy?: (name: string, args: unknown) => Promise<unknown | undefined>,
): void {
  const low = server.server as LowLevel;
  const sdkHandler = low._requestHandlers.get("tools/call");
  if (!sdkHandler) return;
  low.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const name = request.params.name;
    if (!known(name)) {
      const answer = legacy ? await legacy(name, (request.params as { arguments?: unknown }).arguments) : undefined;
      if (answer !== undefined) return answer;
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${name}. tools/list has the tools this connection offers.`);
    }
    return sdkHandler(request, extra) as never;
  });
}
