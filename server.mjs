import { createServer } from 'node:http';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

try {
  const envFile = await readFile(resolve('.env'), 'utf8');
  for (const line of envFile.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* .env is optional; process environment values take precedence. */ }

const host = process.env.HOST || '127.0.0.1';
const port = Number.parseInt(process.env.PORT || '3000', 10);
const publicRoot = resolve('public');
const paymentMode = (process.env.VIGILIA_CHECKOUT_MODE || 'mock').toLowerCase() === 'live' ? 'live' : 'mock';
const vigiliaApiBaseUrl = (process.env.VIGILIA_API_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
let vigiliaMerchantAccessToken = (process.env.VIGILIA_MERCHANT_ACCESS_TOKEN || process.env.VIGILIA_MERCHANT_TOKEN || '').trim();
let vigiliaMerchantRefreshToken = (process.env.VIGILIA_MERCHANT_REFRESH_TOKEN || '').trim();
const vigiliaMerchantEmail = (process.env.VIGILIA_MERCHANT_EMAIL || '').trim();
const vigiliaMerchantPassword = process.env.VIGILIA_MERCHANT_PASSWORD || '';
let vigiliaAuthRecoveryPromise = null;
const publicBaseUrl = resolvePublicBaseUrl(process.env.PUBLIC_BASE_URL, host, port);
const orders = new Map();

function resolvePublicBaseUrl(rawValue, bindHost, bindPort) {
  const fallbackHost = bindHost === '0.0.0.0' || bindHost === '127.0.0.1' ? 'localhost' : bindHost;
  const candidate = (rawValue || `http://${fallbackHost}:${bindPort}`).trim();
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid protocol');
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    throw new Error(`PUBLIC_BASE_URL must be an absolute HTTP or HTTPS URL (received "${candidate}").`);
  }
}

function centsToAmount(cents) {
  return Number((cents / 100).toFixed(2));
}

const products = [
  // Electronics
  {
    id: 'studio-headphones',
    name: 'Studio Wireless Headphones',
    category: 'Electronics',
    price: 129,
    compareAt: 159,
    rating: '4.9',
    reviews: 214,
    badge: 'Bestseller',
    image: '/images/studio-headphones.jpg',
    color: 'sand',
    finish: 'Warm Sand · Anodized Aluminum',
    description: 'Rich, balanced sound with adaptive noise cancellation, 40-hour battery life, and memory-foam ear cushions.',
    specs: ['Adaptive ANC', '40h Battery', 'USB-C & Bluetooth 5.3'],
  },
  {
    id: 'arc-speaker',
    name: 'Arc Portable Speaker',
    category: 'Electronics',
    price: 89,
    compareAt: null,
    rating: '4.8',
    reviews: 136,
    badge: 'New',
    image: '/images/arc-speaker.jpg',
    color: 'blue',
    finish: 'Deep Slate · Acoustic Weave',
    description: '360-degree room-filling sound in a compact, IP67 weather-resistant aluminum and woven acoustic shell.',
    specs: ['360° Spatial Audio', 'IP67 Waterproof', '18h Playback'],
  },
  {
    id: 'stride-band',
    name: 'Stride Fitness Band',
    category: 'Electronics',
    price: 95,
    compareAt: 115,
    rating: '4.8',
    reviews: 109,
    badge: 'New',
    image: '/images/stride-band.jpg',
    color: 'sand',
    finish: 'Brushed Titanium · Sand Weave',
    description: 'A distraction-free, screenless wearable tracking recovery, sleep stages, and daily movement with a breathable knit strap.',
    specs: ['14-Day Battery', 'Sleep & HRV Tracking', '5ATM Water Resistant'],
  },
  {
    id: 'focus-webcam',
    name: 'Focus 4K Webcam',
    category: 'Electronics',
    price: 119,
    compareAt: 139,
    rating: '4.7',
    reviews: 94,
    badge: 'Popular',
    image: '/images/focus-webcam.jpg',
    color: 'cream',
    finish: 'Anodized Graphite · Glass Optics',
    description: 'Ultra-sharp 4K sensor with low-light correction, dual beamforming mics, and a magnetic privacy cap.',
    specs: ['4K 30fps Sony Sensor', 'Magnetic Privacy Cap', 'Dual Studio Mics'],
  },

  // Makeup
  {
    id: 'velvet-lip-tint',
    name: 'Velvet Matte Lip Tint',
    category: 'Makeup',
    price: 28,
    compareAt: 34,
    rating: '4.9',
    reviews: 312,
    badge: 'Bestseller',
    image: '/images/velvet-lip-tint.svg',
    color: 'peach',
    finish: 'Terracotta Rose · Soft Matte',
    description: 'Weightless whipped lip pigment infused with rosehip oil for comfortable all-day blur and hydration.',
    specs: ['Vegan & Cruelty-Free', '12h Soft-Blur Wear', 'Rosehip & Shea'],
  },
  {
    id: 'silk-serum-foundation',
    name: 'Silk Dew Serum Foundation',
    category: 'Makeup',
    price: 46,
    compareAt: null,
    rating: '4.8',
    reviews: 185,
    badge: 'New',
    image: '/images/silk-serum-foundation.svg',
    color: 'sand',
    finish: 'Light-Medium Neutral · Satin Glow',
    description: 'Breathable skincare-first skin tint with niacinamide and squalane that evens tone without settling into fine lines.',
    specs: ['Buildable Coverage', 'Niacinamide + Squalane', '30ml Glass Pump'],
  },
  {
    id: 'petal-cream-blush',
    name: 'Petal Cloud Cream Blush',
    category: 'Makeup',
    price: 32,
    compareAt: null,
    rating: '4.8',
    reviews: 147,
    badge: null,
    image: '/images/petal-cream-blush.svg',
    color: 'peach',
    finish: 'Warm Peony · Dewy Cream',
    description: 'Melting cream-to-powder cheek color that blends effortlessly with fingertips for a natural sunlit flush.',
    specs: ['Finger-Blendable', 'Non-Comedogenic', 'Refillable Compact'],
  },
  {
    id: 'botanical-eye-palette',
    name: 'Botanical 6-Shade Eye Palette',
    category: 'Makeup',
    price: 54,
    compareAt: 64,
    rating: '4.9',
    reviews: 121,
    badge: 'Staff pick',
    image: '/images/botanical-eye-palette.svg',
    color: 'cream',
    finish: 'Earth & Sage · Matte & Satin',
    description: 'Six finely milled neutral and muted sage eyeshadows formulated with jojoba esters for zero fallout.',
    specs: ['6 Curated Shades', 'Talc-Free Formula', 'Built-In Mirror'],
  },

  // Clothes
  {
    id: 'merino-crewneck',
    name: 'Merino Wool Crewneck',
    category: 'Clothes',
    price: 98,
    compareAt: 118,
    rating: '4.9',
    reviews: 204,
    badge: 'Bestseller',
    image: '/images/merino-crewneck.svg',
    color: 'mint',
    finish: 'Deep Forest · 100% Extra-Fine Merino',
    description: 'Thermoregulating midweight knit spun from extra-fine merino wool with ribbed cuffs and a tailored drape.',
    specs: ['100% Extra-Fine Merino', 'Odor-Resistant', 'Sizes XS–XL'],
  },
  {
    id: 'linen-overshirt',
    name: 'Relaxed Linen Overshirt',
    category: 'Clothes',
    price: 84,
    compareAt: null,
    rating: '4.7',
    reviews: 88,
    badge: 'New',
    image: '/images/linen-overshirt.svg',
    color: 'sand',
    finish: 'Oatmeal Flax · European Linen',
    description: 'Structured yet airy layering overshirt with twin utility chest pockets and corozo nut buttons.',
    specs: ['European Flax Linen', 'Corozo Buttons', 'Relaxed Fit'],
  },
  {
    id: 'organic-cotton-tee',
    name: 'Heavyweight Cotton Tee',
    category: 'Clothes',
    price: 38,
    compareAt: null,
    rating: '4.8',
    reviews: 263,
    badge: 'Popular',
    image: '/images/organic-cotton-tee.svg',
    color: 'cream',
    finish: 'Chalk White · 260gsm Organic Jersey',
    description: 'Crisp boxy everyday tee knitted from combed organic cotton that holds its collar shape wash after wash.',
    specs: ['260gsm Organic Cotton', 'Pre-Shrunk', 'Reinforced Collar'],
  },
  {
    id: 'tailored-chino-trousers',
    name: 'Tailored Pleat Trousers',
    category: 'Clothes',
    price: 112,
    compareAt: 135,
    rating: '4.8',
    reviews: 76,
    badge: null,
    image: '/images/tailored-chino-trousers.svg',
    color: 'blue',
    finish: 'Charcoal Olive · Stretch Twill',
    description: 'Clean single-pleat straight-leg trousers cut from breathable organic cotton twill with subtle stretch.',
    specs: ['98% Cotton / 2% Elastane', 'Relaxed Taper', 'Hidden Coin Pocket'],
  },

  // Materials
  {
    id: 'ceramic-pour-over',
    name: 'Stoneware Pour-Over Set',
    category: 'Materials',
    price: 48,
    compareAt: null,
    rating: '4.9',
    reviews: 112,
    badge: 'Staff pick',
    image: '/images/ceramic-pour-over.svg',
    color: 'cream',
    finish: 'Raw Matte Stoneware · Speckled Glaze',
    description: 'Hand-thrown stoneware dripper and matching carafe engineered to retain heat for balanced morning brews.',
    specs: ['Lead-Free Stoneware', '600ml Carafe', 'Dishwasher Safe'],
  },
  {
    id: 'walnut-valet-tray',
    name: 'Solid Walnut Desk Tray',
    category: 'Materials',
    price: 36,
    compareAt: 44,
    rating: '4.8',
    reviews: 95,
    badge: null,
    image: '/images/walnut-valet-tray.svg',
    color: 'peach',
    finish: 'Oiled American Walnut · Cork Base',
    description: 'CNC-milled from solid kiln-dried walnut with dual compartments for keys, earbuds, and everyday carry.',
    specs: ['Solid American Walnut', 'Natural Beeswax Finish', 'Non-Slip Cork Base'],
  },
  {
    id: 'linen-canvas-roll',
    name: 'Heavyweight Raw Canvas Roll',
    category: 'Materials',
    price: 52,
    compareAt: null,
    rating: '4.7',
    reviews: 64,
    badge: 'New',
    image: '/images/linen-canvas-roll.svg',
    color: 'sand',
    finish: 'Unbleached 16oz Cotton Duck · 2m × 1.5m',
    description: 'Archival-grade unprimed 16oz cotton-linen textile cut cleanly for studio upholstery, bags, or painting.',
    specs: ['16oz Heavyweight Weave', '2m × 1.5m Roll', 'Unbleached Natural'],
  },
  {
    id: 'brushed-brass-ruler',
    name: 'Machined Brass Scale & Pen Set',
    category: 'Materials',
    price: 29,
    compareAt: null,
    rating: '4.9',
    reviews: 83,
    badge: null,
    image: '/images/brushed-brass-ruler.svg',
    color: 'cream',
    finish: 'Solid C360 Brass · Metric & Imperial',
    description: 'Precision-etched solid brass architectural straightedge paired with a balanced rollerball desk pen.',
    specs: ['Solid C360 Brass', 'Laser-Etched Scale', 'Develops Natural Patina'],
  },

  // Workspace
  {
    id: 'halo-lamp',
    name: 'Halo Desk Lamp',
    category: 'Workspace',
    price: 64,
    compareAt: null,
    rating: '4.8',
    reviews: 77,
    badge: null,
    image: '/images/halo-lamp.jpg',
    color: 'peach',
    finish: 'Brushed Brass · Matte Cream',
    description: 'Glare-free warm-to-daylight LED illumination with stepless touch dimming designed for focused work and calmer evenings.',
    specs: ['2700K–5000K CRI 95+', 'Stepless Dimmer', 'Articulated Brass Arm'],
  },
  {
    id: 'keys-mechanical',
    name: 'Keys Mechanical Keyboard',
    category: 'Workspace',
    price: 109,
    compareAt: 129,
    rating: '4.9',
    reviews: 182,
    badge: 'Staff pick',
    image: '/images/keys-mechanical.jpg',
    color: 'lavender',
    finish: 'Charcoal Aluminum · Sage Caps',
    description: 'Compact 75% low-profile mechanical keyboard with quiet tactile switches, PBT keycaps, and multi-device wireless pairing.',
    specs: ['75% Low-Profile', 'Hot-Swappable Switches', 'Mac & Windows'],
  },
  {
    id: 'aluminum-laptop-stand',
    name: 'Anodized Laptop Riser',
    category: 'Workspace',
    price: 58,
    compareAt: 68,
    rating: '4.8',
    reviews: 134,
    badge: 'Popular',
    image: '/images/aluminum-laptop-stand.svg',
    color: 'blue',
    finish: 'Bead-Blasted Aluminum · Silicone Pads',
    description: 'Elevates laptops 15cm to eye level for ergonomic posture while keeping airflow clear underneath.',
    specs: ['Supports up to 16"', 'CNC Aluminum', 'Open Cable Routing'],
  },
  {
    id: 'desk-felt-mat',
    name: 'Merino Felt Desk Mat',
    category: 'Workspace',
    price: 42,
    compareAt: null,
    rating: '4.7',
    reviews: 91,
    badge: null,
    image: '/images/desk-felt-mat.svg',
    color: 'sand',
    finish: 'Heather Slate Wool Felt · 80 × 35 cm',
    description: 'Dense 4mm wool-blend desk pad that cushions wrists, dampens keyboard acoustics, and anchors your setup.',
    specs: ['80 × 35 cm', '4mm Dense Felt', 'Anti-Fray Stitched Edge'],
  },

  // Accessories
  {
    id: 'leather-card-holder',
    name: 'Vegetable-Tanned Card Sleeve',
    category: 'Accessories',
    price: 44,
    compareAt: null,
    rating: '4.8',
    reviews: 158,
    badge: null,
    image: '/images/leather-card-holder.svg',
    color: 'peach',
    finish: 'Chestnut Full-Grain Leather',
    description: 'Slim hand-stitched pocket wallet holding up to 6 cards and folded bills with burnished edges.',
    specs: ['Full-Grain Leather', 'RFID Shielded', '4 Slots + Center Pocket'],
  },
  {
    id: 'canvas-weekender-tote',
    name: 'Waxed Canvas Everyday Tote',
    category: 'Accessories',
    price: 76,
    compareAt: 92,
    rating: '4.9',
    reviews: 142,
    badge: 'Bestseller',
    image: '/images/canvas-weekender-tote.svg',
    color: 'mint',
    finish: 'Sand & Forest · Bridle Handles',
    description: 'Weather-resistant 18oz waxed canvas tote with a padded 16-inch laptop sleeve and quick-access slip pocket.',
    specs: ['18oz Waxed Canvas', '16" Laptop Sleeve', '22L Capacity'],
  },
  {
    id: 'titanium-flask',
    name: 'Insulated Titanium Flask',
    category: 'Accessories',
    price: 39,
    compareAt: null,
    rating: '4.8',
    reviews: 119,
    badge: null,
    image: '/images/titanium-flask.svg',
    color: 'blue',
    finish: 'Brushed Grade-1 Titanium · 500ml',
    description: 'Ultralight double-wall vacuum bottle that keeps drinks cold for 24 hours or hot for 12 with zero metallic taste.',
    specs: ['Grade-1 Titanium', '500ml Capacity', 'Leakproof Loop Cap'],
  },
  {
    id: 'polarized-sunglasses',
    name: 'Acetate Polarized Sunglasses',
    category: 'Accessories',
    price: 88,
    compareAt: 105,
    rating: '4.7',
    reviews: 69,
    badge: 'New',
    image: '/images/polarized-sunglasses.svg',
    color: 'cream',
    finish: 'Espresso Acetate · Forest UV400',
    description: 'Hand-finished plant-based acetate frames fitted with scratch-resistant CR-39 polarized sun lenses.',
    specs: ['100% UV400 Polarized', 'Italian Acetate', '5-Barrel Hinges'],
  },
];
const productIndex = new Map(products.map((product) => [product.id, product]));

function json(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 32_000) throw new Error('Request body is too large.');
  }
  return raw ? JSON.parse(raw) : {};
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function buildPublicAssetUrl(assetPath) {
  return new URL(assetPath, `${publicBaseUrl}/`).toString();
}

function buildOrderDescription(order) {
  const summary = order.items.map((item) => `${item.name} × ${item.quantity}`).join(', ');
  return `TechStore ${order.reference}: ${summary}`.slice(0, 500);
}

function buildCheckoutSessionItems(order) {
  return order.items.map((item) => {
    const product = productIndex.get(item.productId);
    if (!product) {
      throw new HttpError(500, `Catalog item "${item.productId}" is no longer available.`);
    }
    const unitAmountCents = Math.round(product.price * 100);
    return {
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      unitAmount: centsToAmount(unitAmountCents),
      imageUrl: buildPublicAssetUrl(product.image),
    };
  });
}

async function createVigiliaCheckoutSession(order) {
  const basePayload = {
    externalOrderId: order.id,
    description: buildOrderDescription(order),
    amount: centsToAmount(order.totalCents),
    currency: order.currency,
    returnUrl: `${publicBaseUrl}/order-result`,
  };
  const payloadWithItems = {
    ...basePayload,
    items: buildCheckoutSessionItems(order),
  };

  try {
    return await callVigiliaApi('/api/v1/checkout/sessions', {
      method: 'POST',
      body: JSON.stringify(payloadWithItems),
    });
  } catch (error) {
    // Retry once without items so live checkout keeps working until Vigilia enables item line support.
    if (error instanceof HttpError && error.status === 400) {
      return callVigiliaApi('/api/v1/checkout/sessions', {
        method: 'POST',
        body: JSON.stringify(basePayload),
      });
    }
    throw error;
  }
}

async function persistVigiliaTokens(accessToken, refreshToken) {
  const envPath = resolve('.env');
  let lines = [];
  try {
    lines = (await readFile(envPath, 'utf8')).split(/\r?\n/);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const updated = new Set();
  const replacements = {
    VIGILIA_MERCHANT_ACCESS_TOKEN: accessToken,
    VIGILIA_MERCHANT_REFRESH_TOKEN: refreshToken,
    VIGILIA_MERCHANT_TOKEN: accessToken,
  };
  lines = lines.map((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    const key = match?.[1];
    if (!key || !(key in replacements)) return line;
    updated.add(key);
    return `${key}=${replacements[key]}`;
  });
  for (const [key, value] of Object.entries(replacements)) {
    if (!updated.has(key)) lines.push(`${key}=${value}`);
  }

  const temporaryPath = `${envPath}.vigilia.tmp`;
  await writeFile(temporaryPath, `${lines.join('\n').replace(/\n+$/, '')}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(temporaryPath, envPath);
  process.env.VIGILIA_MERCHANT_ACCESS_TOKEN = accessToken;
  process.env.VIGILIA_MERCHANT_REFRESH_TOKEN = refreshToken;
  process.env.VIGILIA_MERCHANT_TOKEN = accessToken;
  vigiliaMerchantAccessToken = accessToken;
  vigiliaMerchantRefreshToken = refreshToken;
}

async function requestVigiliaAuth(path, credentials) {
  let response;
  try {
    response = await fetch(`${vigiliaApiBaseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(credentials),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new HttpError(502, `Could not reach Vigilia authentication (${error.message || 'network error'}).`);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload && typeof payload.message === 'string' ? payload.message : '';
    throw new HttpError(response.status, message || `Vigilia authentication failed (${response.status}).`);
  }
  const data = payload?.data || payload;
  if (!data?.accessToken || !data?.refreshToken) {
    throw new HttpError(502, 'Vigilia returned incomplete authentication tokens.');
  }
  await persistVigiliaTokens(String(data.accessToken), String(data.refreshToken));
  return vigiliaMerchantAccessToken;
}

async function recoverVigiliaAuth() {
  if (vigiliaAuthRecoveryPromise) return vigiliaAuthRecoveryPromise;
  vigiliaAuthRecoveryPromise = (async () => {
    if (vigiliaMerchantRefreshToken) {
      try {
        return await requestVigiliaAuth('/api/v1/auth/refresh', {
          refreshToken: vigiliaMerchantRefreshToken,
        });
      } catch (error) {
        if (!(error instanceof HttpError) || ![400, 401].includes(error.status)) throw error;
      }
    }
    if (vigiliaMerchantEmail && vigiliaMerchantPassword) {
      return requestVigiliaAuth('/api/v1/auth/login', {
        email: vigiliaMerchantEmail,
        password: vigiliaMerchantPassword,
      });
    }
    throw new HttpError(503, 'Set VIGILIA_MERCHANT_EMAIL and VIGILIA_MERCHANT_PASSWORD to renew the expired merchant token.');
  })();
  try {
    return await vigiliaAuthRecoveryPromise;
  } finally {
    vigiliaAuthRecoveryPromise = null;
  }
}

async function callVigiliaApi(path, options = {}) {
  const requestWithToken = async (token) => {
    try {
      return await fetch(`${vigiliaApiBaseUrl}${path}`, {
        ...options,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new HttpError(502, `Could not reach Vigilia API (${error.message || 'network error'}).`);
    }
  };

  let token = vigiliaMerchantAccessToken;
  if (!token) token = await recoverVigiliaAuth();
  let upstreamResponse = await requestWithToken(token);
  if (upstreamResponse.status === 401) {
    token = await recoverVigiliaAuth();
    upstreamResponse = await requestWithToken(token);
  }

  const payload = await upstreamResponse.json().catch(() => null);
  if (!upstreamResponse.ok) {
    const upstreamMessage = payload && typeof payload.message === 'string' ? payload.message : '';
    if (upstreamResponse.status === 401) {
      throw new HttpError(502, 'Vigilia rejected the renewed merchant credentials.');
    }
    if (upstreamResponse.status === 403) {
      throw new HttpError(502, 'The Vigilia merchant account is not allowed to use this API operation.');
    }
    if (upstreamResponse.status === 400 || upstreamResponse.status === 404 || upstreamResponse.status === 409) {
      throw new HttpError(upstreamResponse.status, upstreamMessage || `Vigilia rejected the request (${upstreamResponse.status}).`);
    }
    throw new HttpError(502, upstreamMessage || `Vigilia returned HTTP ${upstreamResponse.status}.`);
  }

  if (!payload || typeof payload !== 'object') {
    throw new HttpError(502, 'Vigilia returned an invalid JSON response.');
  }
  return payload;
}

const VIGILIA_STATUS_MAP = {
  CREATED: 'PAYMENT_PENDING',
  PROCESSING: 'PAYMENT_PENDING',
  PENDING: 'PAYMENT_PENDING',
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'PAID',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
};

function applyVigiliaSessionToOrder(order, session) {
  if (!session.id || !session.status || !session.externalOrderId) {
    throw new HttpError(502, 'Vigilia returned an incomplete checkout session.');
  }
  if (session.externalOrderId !== order.id) {
    throw new HttpError(409, 'Checkout session does not belong to this order.');
  }
  if (order.vigiliaSessionId && session.id !== order.vigiliaSessionId) {
    throw new HttpError(409, 'Checkout session ID does not match this order.');
  }
  if (String(session.currency || '').toUpperCase() !== order.currency) {
    throw new HttpError(409, 'Checkout session currency does not match this order.');
  }
  const sessionAmountCents = Math.round(Number(session.amount) * 100);
  if (!Number.isFinite(sessionAmountCents) || sessionAmountCents !== order.totalCents) {
    throw new HttpError(409, 'Checkout session amount does not match this order.');
  }

  const mappedStatus = VIGILIA_STATUS_MAP[session.status];
  if (!mappedStatus) {
    throw new HttpError(502, `Unsupported Vigilia session status: ${session.status}.`);
  }

  order.vigiliaSessionId = session.id;
  order.vigiliaStatus = session.status;
  order.vigiliaTransactionId = session.transactionId ?? null;
  order.vigiliaExpiresAt = session.expiresAt ?? null;
  order.checkoutUrl = session.checkoutUrl ?? order.checkoutUrl;
  order.status = mappedStatus;
  if (session.status === 'APPROVED' && !order.paidAt) {
    order.paidAt = new Date().toISOString();
  }
  order.updatedAt = new Date().toISOString();
  return order;
}

async function handleApi(request, response, pathname) {
  if (pathname === '/api/config' && request.method === 'GET') {
    const authConfigured = Boolean(
      vigiliaMerchantAccessToken || vigiliaMerchantRefreshToken || (vigiliaMerchantEmail && vigiliaMerchantPassword),
    );
    return json(response, 200, { paymentMode, liveCheckoutConfigured: authConfigured });
  }
  if (pathname === '/api/products' && request.method === 'GET') {
    return json(response, 200, { items: products });
  }
  if (pathname === '/api/orders' && request.method === 'POST') {
    let input;
    try { input = await readJson(request); } catch (error) { return json(response, 400, { message: error.message || 'Invalid JSON.' }); }
    const customer = input.customer || {};
    const items = Array.isArray(input.items) ? input.items : [];
    if (!String(customer.name || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(customer.email || ''))) {
      return json(response, 400, { message: 'Enter your name and a valid email address.' });
    }
    if (!String(customer.address || '').trim() || !String(customer.city || '').trim() || !String(customer.postalCode || '').trim()) {
      return json(response, 400, { message: 'Complete your delivery address to continue.' });
    }
    if (items.length < 1 || items.length > 40) return json(response, 400, { message: 'Your cart is empty or contains too many items.' });

    const normalizedItems = [];
    for (const item of items) {
      const product = productIndex.get(String(item.productId));
      const quantity = Number(item.quantity);
      if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        return json(response, 400, { message: 'One or more cart items are invalid.' });
      }
      const unitPriceCents = Math.round(product.price * 100);
      normalizedItems.push({
        productId: product.id,
        name: product.name,
        unitPrice: centsToAmount(unitPriceCents),
        unitPriceCents,
        quantity,
      });
    }
    const subtotalCents = normalizedItems.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
    const shippingCents = subtotalCents >= 10_000 ? 0 : 895;
    const totalCents = subtotalCents + shippingCents;
    const id = randomUUID();
    const order = {
      id,
      reference: `TS-${id.slice(0, 8).toUpperCase()}`,
      merchant: 'TechStore',
      currency: 'USD',
      items: normalizedItems,
      customer: {
        name: String(customer.name).trim().slice(0, 100),
        email: String(customer.email).trim().toLowerCase().slice(0, 180),
        address: String(customer.address).trim().slice(0, 180),
        city: String(customer.city).trim().slice(0, 80),
        postalCode: String(customer.postalCode).trim().slice(0, 24),
      },
      subtotal: centsToAmount(subtotalCents),
      shipping: centsToAmount(shippingCents),
      total: centsToAmount(totalCents),
      subtotalCents,
      shippingCents,
      totalCents,
      status: 'AWAITING_PAYMENT',
      paymentMode,
      vigiliaSessionId: null,
      vigiliaStatus: null,
      vigiliaTransactionId: null,
      vigiliaExpiresAt: null,
      checkoutUrl: null,
      paidAt: null,
      createdAt: new Date().toISOString(),
    };
    orders.set(id, order);
    return json(response, 201, { order });
  }

  const checkoutSessionMatch = pathname.match(/^\/api\/orders\/([\da-f-]+)\/checkout-session$/i);
  if (checkoutSessionMatch && request.method === 'POST') {
    if (paymentMode !== 'live') {
      return json(response, 409, { message: 'Live Vigilia checkout is only available when VIGILIA_CHECKOUT_MODE=live.' });
    }
    const order = orders.get(checkoutSessionMatch[1]);
    if (!order) return json(response, 404, { message: 'Order not found.' });
    if (order.status === 'PAID') return json(response, 409, { message: 'This order is already paid.' });

    try {
      const session = await createVigiliaCheckoutSession(order);
      if (!session.checkoutUrl) {
        throw new HttpError(502, 'Vigilia did not return a checkoutUrl.');
      }
      applyVigiliaSessionToOrder(order, session);
      return json(response, 201, {
        order,
        sessionId: session.id,
        status: session.status,
        checkoutUrl: session.checkoutUrl,
      });
    } catch (error) {
      return json(response, error instanceof HttpError ? error.status : 502, {
        message: error.message || 'Could not create Vigilia checkout session.',
      });
    }
  }

  const verifyPaymentMatch = pathname.match(/^\/api\/orders\/([\da-f-]+)\/verify-payment$/i);
  if (verifyPaymentMatch && request.method === 'POST') {
    if (paymentMode !== 'live') {
      return json(response, 409, { message: 'Live Vigilia verification is only available when VIGILIA_CHECKOUT_MODE=live.' });
    }
    const order = orders.get(verifyPaymentMatch[1]);
    if (!order) return json(response, 404, { message: 'Order not found for external_order_id.' });

    let input = {};
    try { input = await readJson(request); } catch (error) { return json(response, 400, { message: error.message || 'Invalid JSON.' }); }
    const returnedSessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';

    if (!order.vigiliaSessionId) {
      return json(response, 409, { message: 'This order does not have a Vigilia checkout session.' });
    }
    if (returnedSessionId && returnedSessionId !== order.vigiliaSessionId) {
      return json(response, 409, { message: 'Returned checkout_session_id does not match this order.' });
    }

    try {
      const session = await callVigiliaApi(`/api/v1/checkout/sessions/${encodeURIComponent(order.vigiliaSessionId)}`, {
        method: 'GET',
      });
      applyVigiliaSessionToOrder(order, session);
      return json(response, 200, { order, vigiliaStatus: session.status });
    } catch (error) {
      return json(response, error instanceof HttpError ? error.status : 502, {
        message: error.message || 'Could not verify payment status with Vigilia.',
      });
    }
  }

  const demoPaymentMatch = pathname.match(/^\/api\/orders\/([\da-f-]+)\/demo-payment$/i);
  if (demoPaymentMatch && request.method === 'POST') {
    if (paymentMode !== 'mock') return json(response, 503, { message: 'Demo payments are disabled while VIGILIA_CHECKOUT_MODE=live.' });
    const order = orders.get(demoPaymentMatch[1]);
    if (!order) return json(response, 404, { message: 'Order not found.' });
    if (order.status !== 'AWAITING_PAYMENT') return json(response, 409, { message: 'This order already has a payment result.' });
    let input;
    try { input = await readJson(request); } catch (error) { return json(response, 400, { message: error.message || 'Invalid JSON.' }); }
    const outcomes = new Set(['APPROVED', 'PENDING_REVIEW', 'REJECTED']);
    if (!outcomes.has(input.outcome)) return json(response, 400, { message: 'Choose a valid demo outcome.' });
    order.status = input.outcome === 'APPROVED' ? 'DEMO_APPROVED' : `DEMO_${input.outcome}`;
    order.updatedAt = new Date().toISOString();
    return json(response, 200, { order });
  }

  const orderMatch = pathname.match(/^\/api\/orders\/([\da-f-]+)$/i);
  if (orderMatch && request.method === 'GET') {
    const order = orders.get(orderMatch[1]);
    return order ? json(response, 200, { order }) : json(response, 404, { message: 'Order not found.' });
  }
  return json(response, 404, { message: 'API route not found.' });
}

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

async function serveStatic(response, pathname) {
  let safePath;
  try { safePath = decodeURIComponent(pathname); } catch { response.writeHead(400).end('Bad path'); return; }
  if (safePath === '/' || safePath === '/order-result') safePath = '/index.html';
  const filePath = resolve(publicRoot, `.${safePath}`);
  if (filePath !== publicRoot && !filePath.startsWith(publicRoot + sep)) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  try {
    if (!(await stat(filePath)).isFile()) throw new Error('Not a file');
    const contents = await readFile(filePath);
    response.writeHead(200, { 'content-type': mimeTypes[extname(filePath)] || 'application/octet-stream' });
    response.end(contents);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  }
}

const server = createServer(async (request, response) => {
  let url;
  try { url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`); }
  catch { response.writeHead(400).end('Bad request'); return; }
  if (url.pathname.startsWith('/api/')) return handleApi(request, response, url.pathname);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }
  return serveStatic(response, url.pathname);
});

if (process.argv.includes('--verify-vigilia-auth')) {
  try {
    await callVigiliaApi('/api/v1/merchant/me', { method: 'GET' });
    console.log('Vigilia merchant authentication verified with GET /api/v1/merchant/me.');
  } catch (error) {
    console.error(error.message || 'Vigilia merchant authentication verification failed.');
    process.exitCode = 1;
  }
} else {
  server.listen(port, host, () => {
    console.log(`TechStore is running at http://${host}:${port}`);
    console.log(`Payment mode: ${paymentMode.toUpperCase()} (public return base: ${publicBaseUrl})`);
  });
}
