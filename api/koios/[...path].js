const KOIOS_HOSTS = {
  preprod: "https://preprod.koios.rest/api/v1",
  preview: "https://preview.koios.rest/api/v1",
  mainnet: "https://api.koios.rest/api/v1",
};

function readRaw(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    req.on("data", function (c) {
      chunks.push(c);
    });
    req.on("end", function () {
      resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
}

module.exports = async function handler(req, res) {
  try {
    const raw = req.query.path;
    const segments = Array.isArray(raw) ? raw.slice() : raw ? [raw] : [];
    const network = segments.shift() || "preprod";
    const host = KOIOS_HOSTS[network];
    if (!host) {
      res.status(400).json({ error: "Unsupported network", network: network });
      return;
    }

    const qIndex = req.url.indexOf("?");
    const search = qIndex >= 0 ? req.url.slice(qIndex) : "";
    const target = host + "/" + segments.join("/") + search;

    const headers = { Accept: "application/json" };
    if (req.headers["content-type"]) {
      headers["Content-Type"] = req.headers["content-type"];
    }
    if (req.headers["accept"]) {
      headers["Accept"] = req.headers["accept"];
    }

    let body;
    if (req.method !== "GET" && req.method !== "HEAD") {
      body = await readRaw(req);
    }

    const upstream = await fetch(target, {
      method: req.method,
      headers: headers,
      body: body && body.length ? body : undefined,
    });

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.status(upstream.status);
    res.setHeader(
      "Content-Type",
      upstream.headers.get("content-type") || "application/json",
    );
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS, HEAD");
    res.send(buf);
  } catch (err) {
    res.status(502).json({ error: "Proxy failed", message: String(err && err.message ? err.message : err) });
  }
};

module.exports.config = { api: { bodyParser: false } };
