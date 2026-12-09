/**
 * Payment boundary for TechStore.
 * Routes live checkout session creation and verification through the TechStore
 * Node backend so merchant credentials stay on the server.
 */
async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `Request failed (${response.status}).`);
  return payload;
}

export const VigiliaCheckoutAdapter = {
  async getConfig() {
    return request('/api/config');
  },

  async getMode() {
    const { paymentMode } = await request('/api/config');
    return paymentMode;
  },

  async createOrder(orderInput) {
    const { order } = await request('/api/orders', { method: 'POST', body: JSON.stringify(orderInput) });
    return order;
  },

  async startLiveCheckout(orderId) {
    return request(`/api/orders/${encodeURIComponent(orderId)}/checkout-session`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async verifyLiveCheckout(orderId, sessionId) {
    return request(`/api/orders/${encodeURIComponent(orderId)}/verify-payment`, {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  },

  async submitDemoOutcome(orderId, outcome) {
    const { order } = await request(`/api/orders/${encodeURIComponent(orderId)}/demo-payment`, {
      method: 'POST',
      body: JSON.stringify({ outcome }),
    });
    return order;
  },
};
