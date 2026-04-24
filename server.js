const express = require('express');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const WebSocket = require('ws');

// ── Packaged-exe vs dev path resolution ───────────────────────
// When bundled with pkg, process.pkg is defined and __dirname points
// into the read-only snapshot. Writable data must live beside the exe.
const isPackaged = typeof process.pkg !== 'undefined';
const EXE_DIR    = isPackaged ? path.dirname(process.execPath) : __dirname;

// Writable state files go next to the exe (or in the project root for dev)
const STATE_DIR = path.join(EXE_DIR, 'mapping_states');

// Static web files — snapshot in packaged mode, ./public in dev
const STATIC_DIR = path.join(__dirname, 'public');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Serve mapping_states from the writable directory first, then general statics
app.use('/mapping_states', express.static(STATE_DIR));
app.use(express.static(STATIC_DIR));

try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
} catch (e) {}

let currentVersion = Date.now();
let currentImageName = 'drawing.png';

function getMappingKey(mapping) {
    const raw = (mapping && typeof mapping === 'string' && mapping.trim()) ? mapping.trim() : 'drawing';
    const safePrefix = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 64) || 'drawing';
    const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
    return `${safePrefix}__${hash}`;
}

// Return the server's local IP that shares a subnet with the given target IP
function getBestLocalIP(targetIP) {
    const nets = os.networkInterfaces();
    const allAddrs = [];

    for (const iface of Object.values(nets)) {
        for (const addr of iface) {
            if (addr.family !== 'IPv4' || addr.internal) continue;
            allAddrs.push(addr);
        }
    }

    if (targetIP) {
        const tParts = targetIP.split('.').map(Number);
        for (const addr of allAddrs) {
            const aParts = addr.address.split('.').map(Number);
            const mParts = addr.netmask.split('.').map(Number);
            const sameSubnet = mParts.every((m, i) => (aParts[i] & m) === (tParts[i] & m));
            if (sameSubnet) return addr.address;
        }
    }

    return allAddrs.length ? allAddrs[0].address : '127.0.0.1';
}

// Proxy Director API calls so cross-VLAN clients (e.g. iPad on a different subnet)
// don't need direct access to the disguise server — the engineer PC bridges the gap.
app.post('/proxy-director', (req, res) => {
    const { directorUrl, body } = req.body;
    if (!directorUrl) return res.status(400).json({ error: 'Missing directorUrl' });

    let target;
    try { target = new URL(directorUrl); }
    catch { return res.status(400).json({ error: 'Invalid directorUrl' }); }

    const payload = Buffer.from(JSON.stringify(body || {}));
    const options = {
        hostname: target.hostname,
        port: target.port || 80,
        path: target.pathname + (target.search || ''),
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Content-Length': payload.length,
        },
    };

    const proxyReq = http.request(options, (proxyRes) => {
        res.status(proxyRes.statusCode);
        proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
        res.status(502).json({ error: 'Cannot reach Director: ' + err.message });
    });

    proxyReq.write(payload);
    proxyReq.end();
});

app.get('/server-ip', (req, res) => {
    const target = (req.query.target || '').trim();
    res.json({ ip: getBestLocalIP(target) });
});

// Push the current mapping PNG to a remote path
app.post('/push-to-disguise', (req, res) => {
    const { mappingKey, destDir } = req.body;
    if (!mappingKey || !destDir) {
        return res.status(400).json({ error: 'Missing mappingKey or destDir' });
    }
    const key = getMappingKey(mappingKey);
    const srcFile = path.join(STATE_DIR, `${key}.png`);
    if (!fs.existsSync(srcFile)) {
        return res.status(404).json({ error: 'No PNG saved for this mapping yet — draw something first' });
    }
    const fileName = path.basename(srcFile);

    // Use Node.js I/O directly — avoids robocopy ERROR 32 caused by antivirus
    try {
        fs.mkdirSync(destDir, { recursive: true });
    } catch (mkdirErr) {
        return res.status(500).json({ error: 'Cannot create destination folder: ' + mkdirErr.message });
    }

    fs.readFile(srcFile, (readErr, data) => {
        if (readErr) {
            return res.status(500).json({ error: 'Cannot read source file: ' + readErr.message });
        }

        // Try writing; if EBUSY (file in use by d3), increment version suffix _v2, _v3 …
        const ext  = path.extname(fileName);
        const base = path.basename(fileName, ext);

        function tryWrite(version) {
            const vName = version === 1 ? fileName : `${base}_v${version}${ext}`;
            const dest  = path.join(destDir, vName);
            fs.writeFile(dest, data, (writeErr) => {
                if (writeErr && writeErr.code === 'EBUSY' && version < 99) {
                    return tryWrite(version + 1);
                }
                if (writeErr) {
                    return res.status(500).json({ error: 'Cannot write to destination: ' + writeErr.message });
                }
                console.log(`Pushed ${vName} → ${destDir}`);
                res.json({ success: true, fileName: vName });
            });
        }

        tryWrite(1);
    });
});

// Save the drawing as a transparent PNG
app.post('/upload', (req, res) => {
    const { image, mapping, canvasState } = req.body;
    const base64Data = image.replace(/^data:image\/png;base64,/, "");

    currentVersion = Date.now();
    const mappingKey = getMappingKey(mapping);
    const fileName = `${mappingKey}.png`;
    const filePath = path.join(STATE_DIR, fileName);
    const statePath = path.join(STATE_DIR, `${mappingKey}.json`);

    fs.writeFile(filePath, base64Data, 'base64', (err) => {
        if (err) return res.status(500).send("Error saving");

        const stateJson = JSON.stringify(canvasState || { version: '5.3.1', objects: [] });
        fs.writeFile(statePath, stateJson, 'utf8', (stateErr) => {
            if (stateErr) return res.status(500).send("Error saving state");
            currentImageName = fileName;
            console.log(`Updated Ograph Version: ${currentVersion}, file: ${currentImageName}`);
            res.send({ success: true, version: currentVersion, image: currentImageName });
        });
    });
});

app.get('/mapping-state/:mapping', (req, res) => {
    const mappingKey = getMappingKey(req.params.mapping);
    const statePath = path.join(STATE_DIR, `${mappingKey}.json`);
    res.set('Cache-Control', 'no-store, max-age=0');

    fs.readFile(statePath, 'utf8', (err, text) => {
        if (err) {
            if (err.code === 'ENOENT') return res.json({ success: true, exists: false });
            return res.status(500).send("Error reading state");
        }
        try {
            const state = JSON.parse(text);
            res.json({ success: true, exists: true, state });
        } catch (parseErr) {
            res.status(500).send("Error parsing state");
        }
    });
});

app.get('/metadata', (req, res) => {
    res.json({ imageUrl: `/mapping_states/${currentImageName}?v=${currentVersion}` });
});

// ── WebSocket live frame relay ─────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/live' });

let latestFrame = null;

wss.on('connection', (ws, req) => {
    const isEditor = (req.url || '').includes('role=editor');

    if (!isEditor && latestFrame) {
        ws.send(latestFrame, { binary: true });
    }

    if (isEditor) {
        ws.on('message', (data, isBinary) => {
            latestFrame = data;
            wss.clients.forEach(client => {
                if (client !== ws && client.readyState === WebSocket.OPEN) {
                    client.send(data, { binary: isBinary });
                }
            });
        });
    }

    ws.on('error', () => {});
});

// ── Server startup with port fallback ─────────────────────────
const HOST = process.env.HOST || '0.0.0.0';
const BASE_PORT = Number.parseInt(process.env.PORT || '5462', 10) || 5462;

function startServer(port, didFallback = false) {
    server.once('error', (err) => {
        if (!didFallback && err && err.code === 'EADDRINUSE') {
            server.close(() => {
                console.warn(`Port ${port} is in use. Trying ${port + 1} instead...`);
                startServer(port + 1, true);
            });
            return;
        }
        console.error('Server failed to start:', err);
        process.exit(1);
    });

    server.listen(port, HOST, () => {
        const url = `http://localhost:${port}`;
        console.log(`Spikemarks running → ${url}`);
        console.log(`WebSocket live stream → ws://0.0.0.0:${port}/live`);
        console.log(`Data folder → ${STATE_DIR}`);
        // Auto-open browser when running as a packaged exe
        if (isPackaged) {
            exec(`start "" "${url}"`);
        }
    });
}

startServer(BASE_PORT);
