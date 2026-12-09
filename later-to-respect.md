# TechStore deployment checklist

The local checkout flow is working. The integration should carry over, but production needs public HTTPS addresses, persistent order storage, and a production-safe merchant credential.

## 1. Railway environment variables

Set these as Railway service variables, not in frontend JavaScript or a committed .env file:

VIGILIA_CHECKOUT_MODE=live
VIGILIA_API_BASE_URL=https://<public-vigilia-api-domain>
VIGILIA_MERCHANT_TOKEN=<merchant-access-credential>
PUBLIC_BASE_URL=https://<public-techstore-domain>
HOST=0.0.0.0
PORT=<Railway-provided-port>

- VIGILIA_API_BASE_URL must point to Vigilia’s public API Gateway, not its hosted checkout page or an internal GKE address.
- PUBLIC_BASE_URL must be the public TechStore origin. Vigilia uses it to return the customer to /order-result.
- Let Railway provide PORT; the store server must listen on that port and bind to 0.0.0.0.
- Never send the merchant token to the browser. The store backend uses it for server-to-server API calls.

Credential note: the merchant access token you used locally was issued by login and reported an expiry of 24 hours. Treat that as a temporary testing credential. Before production, confirm Vigilia’s supported token refresh or service credential process; don’t assume a pasted login token is permanent.

## 2. Vigilia deployment settings

Vigilia must also have public HTTPS endpoints reachable by both Railway and the customer’s browser.

Set the transaction service’s hosted checkout URL to its public page, for example:

VIGILIA_CHECKOUT_HOSTED_URL=https://<public-vigilia-checkout-domain>/hosted-checkout.html

Expose the API Gateway through HTTPS ingress/load balancing. Keep the transaction service behind the gateway rather than exposing it directly. Deploy the transaction-service database migrations along with the code; the checkout items and sessions rely on them.

## 3. Persist TechStore orders

The current simulated store keeps orders in memory. Replace that with persistent storage before production.

Persist the order, its server-calculated total, the Vigilia session ID, and the payment status. This lets TechStore complete verification if Railway restarts while a customer is paying. Make order/session creation and return verification safe to retry so a repeated request or redirect does not create duplicate orders or mark an order paid twice.

## 4. Keep the checkout contract intact

- Calculate prices and shipping on the store server from trusted catalog data. The browser must not choose the charged amount.
- Send externalOrderId, description, amount, currency, returnUrl, and the item snapshots (productId, name, quantity, unitAmount, imageUrl). The session amount is the authoritative total, including shipping.
- Use absolute HTTPS image URLs reachable by the customer’s browser, such as a TechStore CDN URL. Don’t use localhost or Railway’s temporary filesystem for production images.
- After the customer returns, have the store backend query Vigilia using the merchant credential. Mark the order paid only when Vigilia’s verified session reports APPROVED; the redirect itself is not proof of payment.
- Handle pending, rejected, expired, and API-error outcomes. Keep the cart/order available when payment is not verified as approved.

The current test contract has no webhook, so the return flow should continue to verify status by calling Vigilia’s API. The contract is in checkout-sessions-openapi.yaml.

## 5. Production smoke checks

After deployment, test a new order and confirm:

1. TechStore creates a Vigilia session and redirects to Vigilia’s public checkout URL.
2. Product images load from their public HTTPS URLs.
3. An approved payment appears in Vigilia’s transaction history and credits the merchant.
4. TechStore verifies that approval server-side and marks the matching order paid.
5. Pending, rejected, expired, and unavailable-API cases never mark the order paid.
6. The return still works if the store service restarts during checkout.

The local integration is complete; persistent TechStore orders and production-safe merchant credentials are the main work to finish before going live.
