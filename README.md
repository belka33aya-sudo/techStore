# TechStore demo ecommerce site

A standalone storefront for the Vigilia presentation and local checkout integration flow. It runs with Node’s built-in HTTP server and has no package dependencies.

## Run locally

Requirements: Node.js 20 or newer.

```bash
cp .env.example .env
npm start
```

Open <http://localhost:3000>.

The order API recalculates product prices, shipping, and totals on the server using cent-based arithmetic. Demo orders are held in memory and disappear when the server restarts.

## Checkout modes

### Mock mode (`VIGILIA_CHECKOUT_MODE=mock`)

1. Browse and filter the TechStore catalog.
2. Add products to the bag and enter delivery details.
3. Choose **Continue with Vigilia**.
4. In the simulated checkout modal, choose an approved, review, or declined outcome.
5. See the resulting TechStore order state.

Mock outcomes are simulations only and do not call Vigilia or move funds.

### Live local mode (`VIGILIA_CHECKOUT_MODE=live`)

1. Set `VIGILIA_CHECKOUT_MODE=live` in `.env`.
2. Set `VIGILIA_API_BASE_URL=http://localhost:8080` (or the Vigilia service hostname if running in Docker).
3. Set `VIGILIA_MERCHANT_EMAIL` and `VIGILIA_MERCHANT_PASSWORD` in the local `.env` file. The Node backend logs in server-side, refreshes and rotates tokens as needed, and persists access/refresh tokens to `.env`.
4. Set `PUBLIC_BASE_URL` to the browser-reachable store URL (e.g. `http://localhost:3000`).

When the customer clicks **Continue with Vigilia**:
- `POST /api/orders` creates an order with server-calculated cent-based totals.
- `POST /api/orders/:id/checkout-session` calls `POST /api/v1/checkout/sessions` with `externalOrderId` set to the order UUID, the server-calculated `amount`, and a server-built `items` array (`productId`, `name`, `quantity`, `unitAmount`, and public `imageUrl` rooted at `PUBLIC_BASE_URL`), falling back cleanly without `items` if Vigilia returns `400` before `items` support is enabled. It stores Vigilia’s returned session `id` and returns `checkoutUrl` to the browser for redirect.
- On return to `/order-result?checkout_session_id=...&external_order_id=...`, the browser asks the store backend (`POST /api/orders/:id/verify-payment`) to query `GET /api/v1/checkout/sessions/{sessionId}` with the merchant token, confirm the session belongs to that order, and mark the order `PAID` (and clear the cart) only after a verified `APPROVED` status. `CREATED`/`PROCESSING`/`PENDING`/`PENDING_REVIEW`, `REJECTED`, and `EXPIRED` states are handled without marking the order paid or clearing the bag.

## Configuration

See `.env.example`:

- `PORT` and `HOST` control the local HTTP server.
- `PUBLIC_BASE_URL` is the browser-reachable base URL used to build Vigilia’s `returnUrl` (`/order-result`).
- `VIGILIA_CHECKOUT_MODE` selects `mock` or `live`.
- `VIGILIA_API_BASE_URL` sets Vigilia’s server-to-server base URL (`http://localhost:8080` by default).
- `VIGILIA_MERCHANT_EMAIL` and `VIGILIA_MERCHANT_PASSWORD` are used only by the backend for initial login or re-login.
- `VIGILIA_MERCHANT_ACCESS_TOKEN` and `VIGILIA_MERCHANT_REFRESH_TOKEN` store the backend-managed token pair. `VIGILIA_MERCHANT_TOKEN` remains supported as a legacy initial access token.

To verify merchant authentication without creating a checkout or payment, run `node server.mjs --verify-vigilia-auth`. This makes only `GET /api/v1/merchant/me`.
