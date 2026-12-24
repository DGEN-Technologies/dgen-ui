import netlifyAdapter from "@sveltejs/adapter-netlify";
import vercelAdapter from "@sveltejs/adapter-vercel";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

// Vercel sets VERCEL=1 on every build. Picking the adapter from it means the
// same commit deploys to both hosts with no branch-local edit to remember.
const adapter = () =>
  process.env.VERCEL
    ? vercelAdapter({ runtime: "nodejs22.x" })
    : netlifyAdapter();

const isProd = process.env.NODE_ENV === "production";
const isDevDeploy =
  !isProd ||
  process.env.BRANCH === "dev" ||
  process.env.CONTEXT === "deploy-preview" ||
  process.env.CONTEXT === "branch-deploy" ||
  process.env.PUBLIC_DGEN_NETWORK === "testnet" ||
  (process.env.PUBLIC_DGEN_URL || "").includes("dgen-server-dev");

const styleSrc = ["self", "unsafe-inline"];
const imgSrc = ["self", "data:", "https:"];
if (!isProd) {
  imgSrc.push("http://localhost:*");
}

const widgetApiBase =
  process.env.PUBLIC_WIDGET_API_BASE ||
  "https://widget2agent-657488364208.asia-southeast1.run.app";
if (!process.env.PUBLIC_WIDGET_API_BASE) {
  console.warn(
    "[CSP] PUBLIC_WIDGET_API_BASE missing; falling back to default widget URL",
  );
}

// The Lightning-address domain the Spark SDK registers on and then fetches
// LNURL metadata from. It MUST match src/lib/rails/spark.ts's LNURL_DOMAIN.
const lnurlDomain = process.env.VITE_LNURL_DOMAIN || "breez.tips";

const connectSrc = [
  "self",
  "https://dgen-server-staging-21ee.up.railway.app",
  "wss://dgen-server-staging-21ee.up.railway.app",
  "https://mempool.space",
  "https://liquid.network",
  "https://blockstream.info",
  "https://*.breez.technology",
  "https://*.breez.technology:*",
  "wss://*.breez.technology",
  "https://breez.fun",
  `https://${lnurlDomain}`,
  // Spark rail operators
  "https://*.spark.lightspark.com",
  "https://api.lightspark.com",
  "https://*.flashnet.xyz",
  // Spark network status
  "https://spark.money",
  "https://www.spark.money",
  "https://api.sideswap.io",
  "wss://api.sideswap.io",
  "https://cloudflare-dns.com",
  widgetApiBase,
];

if (isDevDeploy) {
  connectSrc.push(
    "https://dgen-server-dev.up.railway.app",
    "wss://dgen-server-dev.up.railway.app",
    "wss://api-testnet.sideswap.io",
  );
}

if (!isProd) {
  connectSrc.push(
    "http://localhost:*",
    "ws://localhost:*",
    "https://localhost:*",
  );
}

const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter(),
    alias: {
      "$lib/*": "./src/lib/*",
    },
    csrf: {
      checkOrigin: true,
    },
    prerender: {
      crawl: false,
      entries: [],
    },
    csp: {
      mode: "auto",
      directives: {
        "default-src": ["self"],
        "script-src": ["self", "wasm-unsafe-eval"],
        "style-src": styleSrc,
        "img-src": imgSrc,
        "font-src": ["self", "data:"],
        "connect-src": connectSrc,
        "frame-ancestors": ["none"],
        "base-uri": ["self"],
        "form-action": ["self"],
        "object-src": ["none"],
        "worker-src": ["self", "blob:"],
        "media-src": ["self"],
        "frame-src": ["self"],
        "upgrade-insecure-requests": isProd,
      },
    },
  },
  onwarn: (warning, handler) => {
    if (warning.code.includes("caption") || warning.filename.includes("Toast"))
      return;
    handler(warning);
  },
};

export default config;
