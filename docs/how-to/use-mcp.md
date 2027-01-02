# Use MCP and browser agents

Connect an AI assistant to ROM Weaver using MCP to search docs and formats, or use a browser agent to fill out tools locally.

MCP (Model Context Protocol) lets tools like Claude or Cursor read public docs and formats. A browser agent (an AI assistant built into Chrome) helps fill out tools on the page while your files stay on your device.

<!-- START doctoc -->
## Table of contents

- [Connect an MCP client](#connect-an-mcp-client)
- [Use a browser agent](#use-a-browser-agent)

<!-- END doctoc -->

## Connect an MCP client

1. Add `https://rom-weaver.com/mcp` in your AI client's MCP settings.
2. Select **Streamable HTTP**. No login or key is needed.
3. Ask the assistant about supported formats or ROM Weaver documentation.

This connection exposes `search_docs` and `get_supported_formats`. It only reads public docs and format data—it cannot access your files or run tools.

Self-hosted deployments need Cloudflare Pages functions for `/mcp`; plain static and Docker deployments do not include it (see [self-hosting](../hosting/self-hosting.md#static-files)).

## Use a browser agent

Use a browser and agent that support WebMCP (follow [Chrome's setup instructions](https://developer.chrome.com/docs/ai/webmcp)).

1. Open [ROM Weaver](https://rom-weaver.com/) in the agent's browser.
2. Tell the agent which tool you want to use (for example, Apply or Checksum) and wait for it to open.
3. Choose your ROM or patch files yourself. Agents cannot pick files from your device.
4. Tell the agent which options to change and ask it to run the tool.
5. Check the confirmation popup, then select **Approve action** or **Cancel**. Keep the tab open until the run finishes.

For example, in Checksum you can ask: “Enable SHA-256 and request checksum calculation.”

If you change a setting by hand while the agent is working, tell the agent to check the page again before running.

If the agent cannot find the tools, check that WebMCP is turned on in your browser and connected to this tab.
