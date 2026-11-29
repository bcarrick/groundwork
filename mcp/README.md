# Groundwork connector for Claude (MCP)

This connector lets Claude design in Groundwork. It works with Claude Desktop, Claude Code, or any MCP client. Claude's actions run in the live app, so you watch the design change as Claude works. Claude can render 3D views and the 2D plan to check its own work.

## How it works

1. Claude starts this MCP server (`server.mjs`) on your computer.
2. The server serves the Groundwork app at http://localhost:7520 and waits there for it to connect.
3. In Groundwork, you click **Connect to Claude** (top bar or home screen). The app connects and runs each tool call in the editor.

The server listens only on your own computer (127.0.0.1). It accepts app connections only from Groundwork addresses: `http://localhost:7520`, the dev server at `http://localhost:5178`, the Mac app at `http://127.0.0.1:7531`, and the hosted site `https://groundwork-3d.web.app`.

Use http://localhost:7520. The hosted site also works in Chrome if you allow its request to access apps on your device, but browsers increasingly block secure public sites from reaching local addresses. That hosted path hasn't been tested.

## Install

Requires Node.js 18 or later. Build the app once, then install the connector:

```bash
npm install
npm run build
cd mcp
npm install
```

Rebuild with `npm run build` after changing the app.

### Claude Desktop

Open Claude Desktop's settings, go to **Developer**, and click **Edit Config**. Add Groundwork to `mcpServers`, using the absolute path to `server.mjs`:

```json
{
  "mcpServers": {
    "groundwork": {
      "command": "node",
      "args": ["/absolute/path/to/groundwork/mcp/server.mjs"]
    }
  }
}
```

Restart Claude Desktop. The Groundwork tools then appear under the tools (connectors) menu in a chat.

### Claude Code

```bash
claude mcp add groundwork -- node /absolute/path/to/groundwork/mcp/server.mjs
```

## Use it

1. Open a chat in Claude Desktop or start Claude Code (this starts the connector).
2. Open http://localhost:7520 in your browser.
3. Click **Connect to Claude**. The dot turns green when connected.
4. Ask Claude, for example:
   - "Start a new 80 by 120 foot lot and design a backyard with a paver patio, a pergola, a fire pit area and privacy plantings along the back fence."
   - "Here are photos of my backyard. Recreate it: the house is 52 feet wide, the patio is about 20 by 14 feet off the back door..."
   - "Load the lot at [address], trace the existing driveway, then add a curved walkway to the front door." (This sends the address to OpenStreetMap.)

Claude works best when you give it real measurements. It can estimate layout and style from photos, but not exact sizes.

## Tools

| Tool | What it does |
|---|---|
| `get_design` | Summary of the site and every object (ids, positions, sizes, materials) |
| `search_catalog` | Find plant (403), object (220) or material (270) ids |
| `new_project`, `set_site` | Start a design and set lot size, north, zone, address, client |
| `load_lot_from_address` | Aerial imagery, terrain and building footprints for a real address |
| `add_object` | House, hardscape, deck, wall or fence, planter, custom shape, pergola, kitchen, steps, string lights, terrain line, property line, label |
| `add_opening` | Doors and windows on a house wall |
| `place_plants`, `place_items` | Plants (positions or rows) and objects (with rotation) |
| `update_object`, `delete_objects` | Change, move, rotate or remove anything |
| `set_terrain` | Overall slope, mounds and dips, lawn material |
| `set_environment` | Time of day, season, sky, surroundings, lights, fire |
| `render_3d`, `render_plan` | Images Claude uses to check its work |
| `get_quantities` | Areas, materials, plant schedule and cost estimate |
| `save_project`, `undo` | Save to the browser; undo changes |

Coordinates use the project's units (feet or meters), with the origin at the site center, x pointing east and y pointing north. Lengths can also be strings like `12'6"` or `3.5m`.

## Settings

- `GROUNDWORK_PORT`: WebSocket port (default `7520`). If you change it, set the same port in the app with `localStorage['groundwork.claudeBridge.v1'] = '{"enabled":true,"port":7600}'` and reload.
- `GROUNDWORK_ALLOWED_ORIGINS`: extra comma-separated origins allowed to connect, for example another hosting address.
