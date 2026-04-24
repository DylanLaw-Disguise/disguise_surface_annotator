# 🎯 Spikemarks

**A stage plot studio and surface annotation tool for [disguise](https://www.disguise.one/) media servers.**

Draw spike marks, labels, and visual guides directly on your projection mapping surfaces — then sync them live to your crew's screens in real time.

---

## What Is This?

Spikemarks is a browser-based drawing app purpose-built for AV engineers working with disguise (d3) systems. It lets you paint on top of your mapping surfaces — think fluorescent spike tape, but on screen.

You pull in surface metadata straight from disguise Designer, draw your marks, and push the result back to disguise so your crew can see exactly where everything lives. There's even a live WebGL preview with a neon glow effect for that extra flair.

---

## Features

| Feature | Details |
|---|---|
| Drawing Tools | Brush, shapes (rect, circle, triangle, line), text, gradient, fill bucket, eyedropper |
| Layers | Full layer system — show/hide, reorder, merge |
| Real-time Preview | Live WebSocket stream from editor to viewer with optional WebGL bloom/glow |
| disguise Integration | Fetch surface metadata from Designer, push PNGs back to disguise project folder |
| Director API Proxy | Bridge Director API calls across VLANs (great for iPad clients) |
| Standalone | Ships as a single `.exe` — no install needed |
| Retro UI | Classic Windows 95 aesthetic. It's a vibe. |

---

## Quick Start

### Run from source

```bash
# Install dependencies
npm install

# Start the server
npm start
```

Then open your browser to **http://localhost:5462**

### Run the prebuilt executable

Grab `spikemarks-v3.exe` from the [Releases](../../releases) page, double-click it, and your browser opens automatically.

---

## How It Works

```
┌─────────────────┐        ┌──────────────────┐        ┌─────────────────┐
│  disguise       │  ←──→  │   Spikemarks      │  ──→   │  Crew Viewer    │
│  Designer/      │        │   (this app)      │        │  view.html      │
│  Director       │        │   port 5462       │        │  WebGL glow     │
└─────────────────┘        └──────────────────┘        └─────────────────┘
                                    │
                              PNG + JSON saved
                              to mapping_states/
```

1. **Load** — Enter your disguise IP and pull in surface names from Designer
2. **Draw** — Paint spike marks, labels, diagrams on the canvas
3. **Save** — Hit upload; a PNG and JSON state file are written to `mapping_states/`
4. **Push** — Send the PNG straight into your disguise project folder
5. **View** — Open `view.html` on any screen for the live glow preview

---

## Server Endpoints

| Endpoint | Method | What it does |
|---|---|---|
| `/` | GET | Editor UI |
| `/view.html` | GET | Live glow preview |
| `/upload` | POST | Save PNG + canvas JSON state |
| `/mapping-state/:name` | GET | Load a saved canvas state |
| `/push-to-disguise` | POST | Copy PNG into disguise project folder |
| `/proxy-director` | POST | Proxy to disguise Director API |
| `/server-ip` | GET | Returns best local IP for remote clients |
| `/live` | WebSocket | Real-time frame relay (editor → viewer) |

---

## Mapping State Files

Every surface gets two files saved in `mapping_states/`:

```
wall_left__direct___10240x2215__d7521bc3a2da.png    ← flattened raster
wall_left__direct___10240x2215__d7521bc3a2da.json   ← editable canvas state
```

The filename encodes the surface name, layer type, resolution, and a short hash so nothing collides.

---

## Building the Executable

```bash
npm run build
# → dist/spikemarks-v3.exe  (~48 MB, self-contained, Windows x64)
```

Uses [`pkg`](https://github.com/yao-pkg/pkg) to bundle the Node.js runtime + all assets into one file.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `5462` | HTTP port (auto-increments if in use) |
| `HOST` | `0.0.0.0` | Bind address |

---

## Stack

- **Backend** — Node.js, Express v5, `ws` WebSocket
- **Frontend** — HTML5 Canvas via [Fabric.js](http://fabricjs.com/), WebGL shaders
- **Build** — `pkg` → single Windows `.exe`
- **Integration** — disguise Designer REST API + Director HTTP API

---

## Tips

- The live viewer supports `?glow=0` to disable the bloom effect if it's too much
- If a PNG is locked by disguise when pushing, Spikemarks will automatically retry with a version suffix (`_v2`, `_v3`, ...)
- The server IP endpoint does subnet matching so it works correctly when your iPad is on a different VLAN

---

Built for the disguise community. Made with love and too much fluorescent tape.
