import { VigiliaCheckoutAdapter } from '/checkout-adapter.js';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const cartStorageKey = 'techstore_demo_cart_v1';
const state = {
  products: [],
  cart: readCart(),
  category: 'All',
  brand: null,
  search: '',
  sort: 'featured',
  mode: 'mock',
  order: null,
  activeProductId: null,
  pendingVerification: null,
};

const brandPicks = {
  Apple: ['studio-headphones', 'focus-webcam', 'aluminum-laptop-stand'],
  Samsung: ['arc-speaker', 'stride-band', 'focus-webcam'],
  adidas: ['merino-crewneck', 'organic-cotton-tee', 'tailored-chino-trousers'],
  Nike: ['linen-overshirt', 'organic-cotton-tee', 'tailored-chino-trousers'],
  'L’Oréal Paris': ['velvet-lip-tint', 'silk-serum-foundation', 'petal-cream-blush'],
  Chanel: ['velvet-lip-tint', 'petal-cream-blush', 'botanical-eye-palette'],
  Dior: ['silk-serum-foundation', 'botanical-eye-palette', 'velvet-lip-tint'],
  'H&M': ['organic-cotton-tee', 'linen-overshirt', 'merino-crewneck'],
  Zara: ['linen-overshirt', 'tailored-chino-trousers', 'organic-cotton-tee'],
  Puma: ['merino-crewneck', 'organic-cotton-tee', 'tailored-chino-trousers'],
  JBL: ['arc-speaker', 'studio-headphones'],
  More: ['ceramic-pour-over', 'halo-lamp', 'leather-card-holder', 'canvas-weekender-tote'],
};

const byId = (id) => document.getElementById(id);
const safe = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);

function readCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(cartStorageKey) || '{}');
    return cart && typeof cart === 'object' ? cart : {};
  } catch {
    return {};
  }
}

function persistCart() {
  localStorage.setItem(cartStorageKey, JSON.stringify(state.cart));
}

function quantityTotal() {
  return Object.values(state.cart).reduce((total, quantity) => total + quantity, 0);
}

function cartLines() {
  return Object.entries(state.cart)
    .map(([id, quantity]) => ({ product: state.products.find((item) => item.id === id), quantity }))
    .filter((line) => line.product);
}

function subtotal() {
  return cartLines().reduce((sum, line) => sum + line.product.price * line.quantity, 0);
}

function shipping() {
  return subtotal() === 0 || subtotal() >= 100 ? 0 : 8.95;
}

function selectCategory(category) {
  state.category = category;
  state.brand = null;
  document.querySelectorAll('[data-category]').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.category === category);
  });
  document.querySelectorAll('[data-brand]').forEach((button) => {
    button.classList.remove('active');
    button.setAttribute('aria-pressed', 'false');
  });
  renderCatalog();
  byId('catalog').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function selectBrand(brand) {
  if (!brandPicks[brand]) return;
  state.brand = brand;
  state.category = 'All';
  state.search = '';
  byId('search-input').value = '';
  byId('clear-search').hidden = true;
  document.querySelectorAll('[data-category]').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.category === 'All');
  });
  document.querySelectorAll('[data-brand]').forEach((button) => {
    const selected = button.dataset.brand === brand;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  renderCatalog();
  byId('catalog').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderCategoryChips() {
  const counts = new Map();
  for (const product of state.products) {
    counts.set(product.category, (counts.get(product.category) || 0) + 1);
  }
  const categories = ['All', ...counts.keys()];
  const container = byId('filters');
  container.innerHTML = categories
    .map((category) => {
      const count = category === 'All' ? state.products.length : counts.get(category) || 0;
      const active = state.category === category ? ' active' : '';
      const label = category === 'All' ? 'All products' : category;
      return `<button class="filter-chip${active}" data-category="${safe(category)}" type="button">${safe(label)} <span>${String(count).padStart(2, '0')}</span></button>`;
    })
    .join('');

  container.querySelectorAll('[data-category]').forEach((button) => {
    button.addEventListener('click', () => selectCategory(button.dataset.category));
  });
}

function getFilteredProducts() {
  const query = state.search.toLowerCase();
  const brandIds = state.brand ? new Set(brandPicks[state.brand] || []) : null;
  const filtered = state.products.filter((product) => {
    const categoryMatch = state.category === 'All' || product.category === state.category;
    const brandMatch = !brandIds || brandIds.has(product.id);
    const searchable = `${product.name} ${product.category} ${product.description} ${product.finish || ''}`.toLowerCase();
    return categoryMatch && brandMatch && (!query || searchable.includes(query));
  });

  if (state.sort === 'price-asc') return [...filtered].sort((a, b) => a.price - b.price);
  if (state.sort === 'price-desc') return [...filtered].sort((a, b) => b.price - a.price);
  if (state.sort === 'rating') return [...filtered].sort((a, b) => Number(b.rating) - Number(a.rating));
  return filtered;
}

function renderProduct(product) {
  const badge = product.badge ? `<span class="product-badge">${safe(product.badge)}</span>` : '';
  const savings = product.compareAt ? Math.round(product.compareAt - product.price) : 0;
  const discountBadge = savings > 0 ? `<span class="product-save">Save $${savings}</span>` : '';
  const compare = product.compareAt ? `<del>${currency.format(product.compareAt)}</del>` : '';
  const inBagQty = state.cart[product.id] || 0;
  const addLabel = inBagQty > 0 ? `Add (${inBagQty} in bag)` : 'Add to bag';

  return `<article class="product-card" data-product-card="${safe(product.id)}">
    <button class="product-media ${safe(product.color)}" data-open-product="${safe(product.id)}" type="button" aria-label="View details for ${safe(product.name)}">
      <img src="${safe(product.image)}" alt="${safe(product.name)}" loading="lazy" />
      ${badge}
      ${discountBadge}
    </button>
    <div class="product-body">
      <div class="product-meta-row">
        <button class="product-category-btn" data-filter-category="${safe(product.category)}" type="button">${safe(product.category)}</button>
        <span class="product-rating"><b>★</b> ${safe(product.rating)} <small>(${safe(product.reviews)})</small></span>
      </div>
      <h3 class="product-name">
        <button class="product-title-link" data-open-product="${safe(product.id)}" type="button">${safe(product.name)}</button>
      </h3>
      <p class="product-desc">${safe(product.description)}</p>
      <div class="product-footer">
        <div class="product-price">
          <strong>${currency.format(product.price)}</strong>
          ${compare}
        </div>
        <button class="button button-dark add-card-btn" data-add="${safe(product.id)}" type="button">${addLabel}</button>
      </div>
    </div>
  </article>`;
}

function renderCatalog() {
  const filtered = getFilteredProducts();
  const grid = byId('product-grid');
  byId('catalog-title').innerHTML = state.brand === 'More'
    ? 'More <em>to explore.</em>'
    : state.brand
      ? `${safe(state.brand)} <em>picks.</em>`
      : 'Explore the <em>collection.</em>';
  grid.innerHTML = filtered.map(renderProduct).join('');
  byId('no-results').hidden = filtered.length > 0;
  byId('result-count').textContent = `Showing ${filtered.length} ${filtered.length === 1 ? 'product' : 'products'}`;

  grid.querySelectorAll('[data-add]').forEach((button) => {
    button.addEventListener('click', () => addToCart(button.dataset.add));
  });
  grid.querySelectorAll('[data-open-product]').forEach((button) => {
    button.addEventListener('click', () => openProductModal(button.dataset.openProduct));
  });
  grid.querySelectorAll('[data-filter-category]').forEach((button) => {
    button.addEventListener('click', () => selectCategory(button.dataset.filterCategory));
  });
}

function renderCart() {
  const lines = cartLines();
  const count = quantityTotal();
  byId('bag-count').textContent = String(count);
  byId('drawer-count').textContent = `(${count})`;
  byId('cart-empty').hidden = lines.length > 0;
  byId('drawer-footer').hidden = lines.length === 0;

  byId('cart-items').innerHTML = lines
    .map(({ product, quantity }) => `<article class="cart-item">
      <div class="cart-thumb ${safe(product.color)}">
        <img src="${safe(product.image)}" alt="${safe(product.name)}" />
      </div>
      <div class="cart-item-copy">
        <strong>${safe(product.name)}</strong>
        <small>${safe(product.category)} · ${currency.format(product.price)} each</small>
        <div class="quantity-control">
          <button data-quantity="${safe(product.id)}" data-delta="-1" aria-label="Decrease quantity" type="button">−</button>
          <span>${quantity}</span>
          <button data-quantity="${safe(product.id)}" data-delta="1" aria-label="Increase quantity" type="button">+</button>
        </div>
      </div>
      <div class="cart-item-end">
        <strong>${currency.format(product.price * quantity)}</strong>
        <button class="remove-item" data-remove="${safe(product.id)}" type="button">Remove</button>
      </div>
    </article>`)
    .join('');

  byId('cart-items').querySelectorAll('[data-quantity]').forEach((button) => {
    button.addEventListener('click', () => changeQuantity(button.dataset.quantity, Number(button.dataset.delta)));
  });
  byId('cart-items').querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', () => removeFromCart(button.dataset.remove));
  });

  byId('cart-subtotal').textContent = currency.format(subtotal());
  byId('cart-shipping').textContent = shipping() === 0 ? 'Free' : currency.format(shipping());
  byId('shipping-progress').innerHTML = subtotal() >= 100
    ? 'Your order qualifies for <b>free delivery.</b>'
    : `You’re <b>${currency.format(100 - subtotal())}</b> away from free delivery.`;

  renderCheckoutSummary();
}

function renderCheckoutSummary() {
  const lines = cartLines();
  byId('checkout-summary-items').innerHTML = lines
    .map(({ product, quantity }) => `<div class="summary-item">
      <div class="summary-thumb ${safe(product.color)}">
        <img src="${safe(product.image)}" alt="${safe(product.name)}" />
      </div>
      <div class="summary-item-copy">
        <b>${safe(product.name)}</b>
        <small>${safe(product.category)} · Qty ${quantity} · ${currency.format(product.price)}</small>
      </div>
      <strong>${currency.format(product.price * quantity)}</strong>
    </div>`)
    .join('');

  byId('checkout-subtotal').textContent = currency.format(subtotal());
  byId('checkout-shipping').textContent = shipping() === 0 ? 'Free' : currency.format(shipping());
  byId('checkout-total').textContent = currency.format(subtotal() + shipping());
}

function openProductModal(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) return;
  state.activeProductId = product.id;

  byId('pm-image').src = product.image;
  byId('pm-image').alt = product.name;
  const badge = byId('pm-badge');
  badge.textContent = product.badge || '';
  badge.hidden = !product.badge;

  byId('pm-category').innerHTML = `<span></span> ${safe(product.category)}`;
  byId('pm-title').textContent = product.name;
  byId('pm-finish').textContent = product.finish || '';
  byId('pm-rating').innerHTML = `<b>★</b> ${safe(product.rating)} <small>(${safe(product.reviews)} verified reviews)</small>`;
  byId('pm-price').innerHTML = product.compareAt
    ? `<strong>${currency.format(product.price)}</strong><del>${currency.format(product.compareAt)}</del>`
    : `<strong>${currency.format(product.price)}</strong>`;
  byId('pm-description').textContent = product.description;
  byId('pm-specs').innerHTML = (product.specs || []).map((spec) => `<li>${safe(spec)}</li>`).join('');

  toggleOverlay(byId('product-modal'), byId('product-scrim'), true);
}

function closeProductModal() {
  state.activeProductId = null;
  toggleOverlay(byId('product-modal'), byId('product-scrim'), false);
}

function addToCart(productId) {
  if (!state.products.some((product) => product.id === productId)) return;
  state.cart[productId] = Math.min(20, (state.cart[productId] || 0) + 1);
  persistCart();
  renderCatalog();
  renderCart();
  openCart();
}

function changeQuantity(productId, delta) {
  const next = (state.cart[productId] || 0) + delta;
  if (next < 1) delete state.cart[productId];
  else state.cart[productId] = Math.min(20, next);
  persistCart();
  renderCatalog();
  renderCart();
}

function removeFromCart(productId) {
  delete state.cart[productId];
  persistCart();
  renderCatalog();
  renderCart();
}

function toggleOverlay(element, scrim, open) {
  element.classList.toggle('open', open);
  scrim.classList.toggle('open', open);
  element.setAttribute('aria-hidden', String(!open));
  const anyOpen = document.querySelector('.cart-drawer.open, .checkout-modal.open, .vigilia-modal.open, .result-modal.open, .product-modal.open') !== null;
  document.body.classList.toggle('body-lock', anyOpen);
}

function openCart() { toggleOverlay(byId('cart-drawer'), byId('drawer-scrim'), true); }
function closeCart() { toggleOverlay(byId('cart-drawer'), byId('drawer-scrim'), false); }

function openCheckout() {
  if (!quantityTotal()) return;
  closeCart();
  renderCheckoutSummary();
  toggleOverlay(byId('checkout-modal'), byId('checkout-scrim'), true);
}

function closeCheckout() { toggleOverlay(byId('checkout-modal'), byId('checkout-scrim'), false); }

function openVigilia() {
  closeCheckout();
  toggleOverlay(byId('vigilia-modal'), byId('vigilia-scrim'), true);
}

function closeVigilia() { toggleOverlay(byId('vigilia-modal'), byId('vigilia-scrim'), false); }
function openResult() { toggleOverlay(byId('result-modal'), byId('result-scrim'), true); }
function closeResult() { toggleOverlay(byId('result-modal'), byId('result-scrim'), false); }

function showFormError(message) {
  const error = byId('checkout-error');
  error.textContent = message;
  error.hidden = false;
}

function applyModePresentation(mode) {
  state.mode = mode === 'live' ? 'live' : 'mock';
  const isLive = state.mode === 'live';
  byId('mode-ribbon-text').textContent = isLive
    ? 'TEST-MODE STOREFRONT · Connected to Vigilia Hosted Checkout'
    : 'PRESENTATION DEMO · Simulated storefront & Vigilia checkout';
  byId('checkout-mode-caption').innerHTML = isLive
    ? '<span class="demo-dot"></span> Hosted checkout · verified with Vigilia'
    : '<span class="demo-dot"></span> Presentation mode · simulated payment';
}

function showResultModal({ seal, tone, eyebrow, title, copy, reference, note, allowRecheck = false }) {
  byId('result-seal').textContent = seal;
  byId('result-seal').className = `result-seal${tone ? ` ${tone}` : ''}`;
  byId('result-eyebrow').textContent = eyebrow;
  byId('result-title').textContent = title;
  byId('result-copy').textContent = copy;
  byId('result-reference').textContent = reference;
  byId('result-note').textContent = note;
  byId('result-recheck').hidden = !allowRecheck;
  openResult();
}

function renderLiveResult(order, vigiliaStatus) {
  if (vigiliaStatus === 'APPROVED' && order.status === 'PAID') {
    state.cart = {};
    persistCart();
    renderCatalog();
    renderCart();
    state.pendingVerification = null;
    showResultModal({
      seal: '✓',
      tone: '',
      eyebrow: 'VIGILIA PAYMENT CONFIRMED',
      title: 'Payment approved',
      copy: 'Vigilia confirmed your payment and Vigilia Boutique has marked your order as paid.',
      reference: order.reference,
      note: order.vigiliaTransactionId
        ? `Verified server-side with Vigilia · Transaction ${order.vigiliaTransactionId}`
        : 'Verified server-side via Vigilia checkout session status.',
    });
    return;
  }

  if (vigiliaStatus === 'REJECTED') {
    state.pendingVerification = null;
    showResultModal({
      seal: '×',
      tone: 'decline',
      eyebrow: 'VIGILIA PAYMENT DECLINED',
      title: 'Payment declined',
      copy: 'Vigilia declined this payment. Your order was not marked paid and your bag items are preserved.',
      reference: order.reference,
      note: 'No funds were captured. You can return to your bag and try checkout again.',
    });
    return;
  }

  if (vigiliaStatus === 'EXPIRED') {
    state.pendingVerification = null;
    showResultModal({
      seal: '!',
      tone: 'decline',
      eyebrow: 'SESSION EXPIRED',
      title: 'Checkout session expired',
      copy: 'Your Vigilia checkout session expired before payment completed. Your bag is still saved so you can start a new checkout.',
      reference: order.reference,
      note: 'No funds were captured. Create a new checkout session from your bag.',
    });
    return;
  }

  const isReview = vigiliaStatus === 'PENDING_REVIEW';
  showResultModal({
    seal: '◷',
    tone: 'review',
    eyebrow: isReview ? 'AWAITING VIGILIA REVIEW' : 'PAYMENT PENDING',
    title: isReview ? 'Payment under review' : 'Payment not finalized yet',
    copy: isReview
      ? 'Vigilia placed this payment under analyst review. Your order will only be marked paid once Vigilia confirms APPROVED.'
      : `Vigilia currently reports status ${vigiliaStatus}. Check again once authorization completes.`,
    reference: order.reference,
    note: 'Confirmed via Vigilia server-side status lookup. Your bag stays saved until payment is approved.',
    allowRecheck: true,
  });
}

async function verifyReturnedOrder(orderId, sessionId) {
  state.pendingVerification = { orderId, sessionId };
  showResultModal({
    seal: '◷',
    tone: 'review',
    eyebrow: 'CHECKING WITH VIGILIA',
    title: 'Verifying payment…',
    copy: 'Confirming your payment status directly with Vigilia from the store server.',
    reference: orderId,
    note: 'Please wait while Vigilia Boutique verifies the session result.',
  });

  try {
    const { order, vigiliaStatus } = await VigiliaCheckoutAdapter.verifyLiveCheckout(orderId, sessionId);
    state.order = order;
    renderLiveResult(order, vigiliaStatus);
  } catch (error) {
    state.pendingVerification = null;
    showResultModal({
      seal: '!',
      tone: 'decline',
      eyebrow: 'VERIFICATION ERROR',
      title: 'Could not verify payment',
      copy: error.message || 'Vigilia Boutique could not confirm this checkout session with Vigilia.',
      reference: orderId,
      note: 'Your order was not marked paid and your bag has not been cleared.',
    });
  }
}

async function handleReturnRedirect() {
  const params = new URLSearchParams(window.location.search);
  const checkoutSessionId = params.get('checkout_session_id');
  const externalOrderId = params.get('external_order_id');
  if (!checkoutSessionId && !externalOrderId) return;

  window.history.replaceState({}, '', '/');

  if (!checkoutSessionId || !externalOrderId) {
    showResultModal({
      seal: '!',
      tone: 'decline',
      eyebrow: 'INCOMPLETE RETURN',
      title: 'Missing checkout reference',
      copy: 'Vigilia did not include both checkout_session_id and external_order_id in the return URL.',
      reference: externalOrderId || 'Unknown',
      note: 'Your order was not marked paid.',
    });
    return;
  }

  await verifyReturnedOrder(externalOrderId, checkoutSessionId);
}

async function submitCheckout(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  if (!quantityTotal()) {
    showFormError('Your bag is empty. Add something before checking out.');
    return;
  }
  byId('checkout-error').hidden = true;
  byId('checkout-submit').disabled = true;
  byId('checkout-submit').textContent = 'Preparing your order…';
  try {
    const data = new FormData(form);
    const order = await VigiliaCheckoutAdapter.createOrder({
      customer: {
        name: data.get('name'),
        email: data.get('email'),
        address: data.get('address'),
        city: data.get('city'),
        postalCode: data.get('postalCode'),
      },
      items: cartLines().map(({ product, quantity }) => ({ productId: product.id, quantity })),
    });
    state.order = order;
    const config = await VigiliaCheckoutAdapter.getConfig();
    applyModePresentation(config.paymentMode);

    if (state.mode === 'live') {
      byId('checkout-submit').textContent = 'Connecting to Vigilia…';
      const session = await VigiliaCheckoutAdapter.startLiveCheckout(order.id);
      state.order = session.order || order;
      byId('checkout-submit').textContent = 'Redirecting to Vigilia…';
      window.location.assign(session.checkoutUrl);
      return;
    }

    byId('vigilia-reference').textContent = `Order ${order.reference}`;
    byId('vigilia-amount').textContent = currency.format(order.total);
    closeCheckout();
    openVigilia();
  } catch (error) {
    showFormError(error.message || 'Could not prepare this order. Please try again.');
  } finally {
    byId('checkout-submit').disabled = false;
    byId('checkout-submit').innerHTML = 'Continue with Vigilia <svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
  }
}

async function finishDemoPayment(outcome) {
  if (!state.order || state.mode !== 'mock') return;
  const buttons = document.querySelectorAll('.demo-outcome');
  buttons.forEach((button) => { button.disabled = true; });
  try {
    state.order = await VigiliaCheckoutAdapter.submitDemoOutcome(state.order.id, outcome);
    const approved = outcome === 'APPROVED';
    const review = outcome === 'PENDING_REVIEW';
    closeVigilia();
    showResultModal({
      seal: approved ? '✓' : review ? '◷' : '×',
      tone: review ? 'review' : approved ? '' : 'decline',
      eyebrow: 'DEMO PAYMENT RESULT',
      title: approved ? 'Demo approved' : review ? 'Demo sent for review' : 'Demo declined',
      copy: approved
        ? 'The simulated payment was approved. In a live flow, Vigilia would credit Vigilia Boutique after the trusted payment decision.'
        : review
          ? 'The simulated payment is waiting for analyst review. In a live flow, the merchant would receive the result after review.'
          : 'The simulated payment was declined. In a live flow, the buyer’s reserved funds would be released.',
      reference: state.order.reference,
      note: 'No real funds moved. Set VIGILIA_CHECKOUT_MODE=live with VIGILIA_MERCHANT_TOKEN to test real Vigilia sessions.',
    });
    if (approved) {
      state.cart = {};
      persistCart();
      renderCatalog();
      renderCart();
    }
  } catch (error) {
    byId('vigilia-title').textContent = 'Demo result unavailable';
    document.querySelector('.demo-outcomes').innerHTML = `<p class="integration-pending">${safe(error.message || 'Could not record the demo result.')}</p>`;
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function bindEvents() {
  byId('open-cart').addEventListener('click', openCart);
  byId('close-cart').addEventListener('click', closeCart);
  byId('drawer-scrim').addEventListener('click', closeCart);
  byId('keep-shopping').addEventListener('click', closeCart);
  byId('start-checkout').addEventListener('click', openCheckout);
  byId('close-checkout').addEventListener('click', closeCheckout);
  byId('checkout-scrim').addEventListener('click', closeCheckout);
  byId('checkout-form').addEventListener('submit', submitCheckout);
  byId('close-vigilia').addEventListener('click', closeVigilia);
  byId('vigilia-scrim').addEventListener('click', closeVigilia);
  byId('close-result').addEventListener('click', closeResult);
  byId('result-done').addEventListener('click', closeResult);
  byId('result-scrim').addEventListener('click', closeResult);
  byId('result-recheck').addEventListener('click', () => {
    if (!state.pendingVerification) return;
    verifyReturnedOrder(state.pendingVerification.orderId, state.pendingVerification.sessionId);
  });
  byId('close-product-modal').addEventListener('click', closeProductModal);
  byId('product-scrim').addEventListener('click', closeProductModal);
  byId('pm-add').addEventListener('click', () => {
    if (!state.activeProductId) return;
    const id = state.activeProductId;
    closeProductModal();
    addToCart(id);
  });

  document.querySelectorAll('.demo-outcome').forEach((button) => {
    button.addEventListener('click', () => finishDemoPayment(button.dataset.outcome));
  });

  document.querySelectorAll('[data-category]').forEach((button) => {
    button.addEventListener('click', () => {
      selectCategory(button.dataset.category);
    });
  });

  document.querySelectorAll('[data-brand]').forEach((button) => {
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => selectBrand(button.dataset.brand));
  });

  byId('search-input').addEventListener('input', (event) => {
    state.search = event.target.value.trim();
    byId('clear-search').hidden = !state.search;
    renderCatalog();
  });

  byId('clear-search').addEventListener('click', () => {
    byId('search-input').value = '';
    state.search = '';
    byId('clear-search').hidden = true;
    renderCatalog();
  });

  byId('sort-select').addEventListener('change', (event) => {
    state.sort = event.target.value;
    renderCatalog();
  });

  byId('search-toggle').addEventListener('click', () => {
    document.querySelector('#catalog').scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => byId('search-input').focus(), 300);
  });

  byId('reset-filters').addEventListener('click', () => {
    state.category = 'All';
    state.brand = null;
    state.search = '';
    state.sort = 'featured';
    byId('search-input').value = '';
    byId('clear-search').hidden = true;
    byId('sort-select').value = 'featured';
    document.querySelectorAll('[data-category]').forEach((chip) => chip.classList.toggle('active', chip.dataset.category === 'All'));
    document.querySelectorAll('[data-brand]').forEach((button) => {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', 'false');
    });
    renderCatalog();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeResult();
      closeVigilia();
      closeCheckout();
      closeCart();
      closeProductModal();
    }
  });
}

async function init() {
  bindEvents();
  renderCart();
  try {
    const [config, productsPayload] = await Promise.all([
      VigiliaCheckoutAdapter.getConfig().catch(() => ({ paymentMode: 'mock' })),
      fetch('/api/products').then((response) => {
        if (!response.ok) throw new Error('Catalog unavailable');
        return response.json();
      }),
    ]);
    applyModePresentation(config.paymentMode);
    state.products = productsPayload.items || [];
    renderCategoryChips();
    renderCatalog();
    renderCart();
    await handleReturnRedirect();
  } catch {
    byId('product-grid').innerHTML = '<p class="loading-state">The collection could not load. Refresh to try again.</p>';
  }
}

init();
