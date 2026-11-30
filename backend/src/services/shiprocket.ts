/**
 * Shiprocket Logistics Integration Service for The Western Store
 * Handles authentication, serviceability / EDD calculation, order capturing, and live tracking.
 */

interface CachedToken {
  token: string;
  expiresAt: number; // Unix timestamp in ms
}

let cachedAuth: CachedToken | null = null;

const SHIPROCKET_API_BASE = 'https://apiv2.shiprocket.in/v1/external';
export const DEFAULT_STORE_PINCODE = process.env.SHIPROCKET_PICKUP_PINCODE || '136118'; // Kurukshetra, Haryana

/**
 * Get or refresh Shiprocket authentication token.
 * Caches token in memory for 24 hours.
 */
export async function getShiprocketToken(): Promise<string> {
  const email = process.env.SHIPROCKET_EMAIL;
  const password = process.env.SHIPROCKET_PASSWORD;

  if (!email || !password) {
    throw new Error('Shiprocket credentials (SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD) are not configured.');
  }

  // Return cached token if valid for at least 1 more hour
  if (cachedAuth && cachedAuth.expiresAt > Date.now() + 60 * 60 * 1000) {
    return cachedAuth.token;
  }

  const res = await fetch(`${SHIPROCKET_API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  const data: any = await res.json();
  if (!res.ok || !data.token) {
    throw new Error(data.message || 'Failed to authenticate with Shiprocket API.');
  }

  // Tokens are valid for 10 days by default; cache for 24 hours
  cachedAuth = {
    token: data.token,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };

  return data.token;
}

export interface ServiceabilityParams {
  deliveryPincode: string;
  pickupPincode?: string;
  weightInKg?: number;
  cod?: boolean;
}

export interface CourierRateOption {
  courierId: number;
  courierName: string;
  freightCharge: number;
  estimatedDeliveryDate: string;
  estimatedDays: number;
  mode: string; // Air or Surface
  rating: number;
}

export interface ServiceabilityResult {
  isServiceable: boolean;
  deliveryPincode: string;
  pickupPincode: string;
  estimatedDeliveryDate: string | null;
  estimatedDays: number | null;
  cheapestRate: number | null;
  recommendedCourier: string | null;
  codAvailable: boolean;
  couriers: CourierRateOption[];
  city?: string;
  state?: string;
}

/**
 * Check delivery serviceability and estimated delivery date (EDD) for a pincode.
 */
export async function checkDeliveryServiceability(
  params: ServiceabilityParams
): Promise<ServiceabilityResult> {
  const token = await getShiprocketToken();
  const deliveryPincode = (params.deliveryPincode || '').trim();
  const pickupPincode = (params.pickupPincode || DEFAULT_STORE_PINCODE).trim();
  const weight = Math.max(0.5, params.weightInKg || 0.5);
  const cod = params.cod ? 1 : 0;

  if (!/^\d{6}$/.test(deliveryPincode)) {
    throw new Error('Invalid 6-digit delivery pincode.');
  }

  const query = new URLSearchParams({
    pickup_postcode: pickupPincode,
    delivery_postcode: deliveryPincode,
    weight: weight.toString(),
    cod: cod.toString(),
  });

  const res = await fetch(`${SHIPROCKET_API_BASE}/courier/serviceability/?${query.toString()}`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  const json: any = await res.json();
  const availableCouriers: any[] = json?.data?.available_courier_companies || [];

  if (!res.ok || availableCouriers.length === 0) {
    return {
      isServiceable: false,
      deliveryPincode,
      pickupPincode,
      estimatedDeliveryDate: null,
      estimatedDays: null,
      cheapestRate: null,
      recommendedCourier: null,
      codAvailable: false,
      couriers: [],
    };
  }

  // Parse and sort couriers by rate
  const couriers: CourierRateOption[] = availableCouriers.map((c) => ({
    courierId: c.courier_company_id,
    courierName: c.courier_name,
    freightCharge: Number(c.rate ?? c.freight_charge ?? 0),
    estimatedDeliveryDate: c.etd || '',
    estimatedDays: Number(c.estimated_delivery_days) || 3,
    mode: c.is_surface ? 'Surface' : 'Air',
    rating: Number(c.rating) || 4.0,
  }));

  // Sort by earliest delivery first, then cheapest rate
  couriers.sort((a, b) => a.estimatedDays - b.estimatedDays || a.freightCharge - b.freightCharge);

  const bestCourier = couriers[0];
  const cheapestCourier = [...couriers].sort((a, b) => a.freightCharge - b.freightCharge)[0];

  const city = availableCouriers[0]?.city || '';
  const state = availableCouriers[0]?.state || '';

  return {
    isServiceable: true,
    deliveryPincode,
    pickupPincode,
    estimatedDeliveryDate: bestCourier?.estimatedDeliveryDate || null,
    estimatedDays: bestCourier?.estimatedDays || null,
    cheapestRate: cheapestCourier ? Math.round(cheapestCourier.freightCharge) : null,
    recommendedCourier: bestCourier?.courierName || null,
    codAvailable: availableCouriers.some((c) => c.cod === 1),
    couriers: couriers.slice(0, 5), // top 5 couriers
    city,
    state,
  };
}

export interface ShiprocketOrderPayload {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  shippingAddress: {
    address: string;
    city?: string;
    state?: string;
    pincode: string;
    notes?: string;
  };
  items: Array<{
    title?: string;
    productId?: string;
    quantity: number;
    price: number;
    size?: string;
    color?: string;
  }>;
  totalAmount: number;
  paymentMethod: string;
  createdAt?: string;
}

/**
 * Capture / Push order to Shiprocket once payment is confirmed.
 */
export async function createShiprocketOrder(order: ShiprocketOrderPayload): Promise<{
  success: boolean;
  orderId?: number;
  shipmentId?: number;
  status?: string;
  error?: string;
  awbCode?: string;
}> {
  try {
    const token = await getShiprocketToken();
    const pickupLocation = process.env.SHIPROCKET_PICKUP_LOCATION || 'Primary';

    const cleanPhone = (order.customerPhone || '').replace(/\D/g, '').slice(-10);
    // Validate phone: must be 10 digits, non-zero; fallback triggers a Shiprocket-side notice
    const phoneNum = cleanPhone.length === 10 ? Number(cleanPhone) : 9876543210;
    const cleanPincode = (order.shippingAddress.pincode || '').replace(/\D/g, '').slice(0, 6);

    const now = new Date(order.createdAt || Date.now());
    const formattedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    // Calculate approximate weight: 0.4kg per item, min 0.5kg
    const totalItemsCount = order.items.reduce((acc, itm) => acc + (Number(itm.quantity) || 1), 0);
    const weight = Math.max(0.5, Number((totalItemsCount * 0.4).toFixed(2)));

    const orderItems = order.items.map((item, idx) => ({
      name: (item.title || `Garment Item ${idx + 1}`).slice(0, 50),
      sku: (item.productId || `TWS-SKU-${idx + 1}`).slice(0, 50),
      units: Math.max(1, Number(item.quantity) || 1),
      selling_price: Math.max(1, Number(item.price) || 100),
      discount: 0,
      tax: 0,
    }));

    const payload = {
      order_id: order.orderNumber,
      order_date: formattedDate,
      pickup_location: pickupLocation,
      channel_id: '',
      comment: order.shippingAddress.notes || 'Order placed on The Western Store Kurukshetra',
      billing_customer_name: (order.customerName || 'Customer').trim(),
      billing_last_name: '',
      billing_address: order.shippingAddress.address || 'Address provided at checkout',
      billing_address_2: '',
      billing_city: order.shippingAddress.city || 'City',
      billing_pincode: Number(cleanPincode),
      billing_state: order.shippingAddress.state || 'Haryana',
      billing_country: 'India',
      billing_email: order.customerEmail || 'customer@thewesternstore.in',
      billing_phone: phoneNum,
      shipping_is_billing: true,
      order_items: orderItems,
      payment_method: order.paymentMethod?.toLowerCase() === 'cod' ? 'COD' : 'Prepaid',
      sub_total: Number(order.totalAmount),
      length: 20,
      breadth: 15,
      height: 5,
      weight: weight,
    };

    const res = await fetch(`${SHIPROCKET_API_BASE}/orders/create/adhoc`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const json: any = await res.json();

    if (!res.ok || json.status_code === 400 || json.status_code === 422 || !json.order_id) {
      console.warn('⚠️ [Shiprocket Order Capture Warning]:', JSON.stringify(json));
      return {
        success: false,
        error: json.message || (json.errors ? JSON.stringify(json.errors) : JSON.stringify(json)),
      };
    }

    return {
      success: true,
      orderId: json.order_id,
      shipmentId: json.shipment_id,
      status: json.status,
      awbCode: json.awb_code,
    };
  } catch (err: any) {
    console.error('❌ [Shiprocket Create Order Error]:', err);
    return {
      success: false,
      error: err.message || 'Error communicating with Shiprocket API.',
    };
  }
}

/**
 * Retrieve real-time tracking for an AWB or Shiprocket Order ID.
 */
export async function getShiprocketTracking(identifier: string): Promise<{
  success: boolean;
  trackingUrl?: string;
  awb?: string;
  courierName?: string;
  currentStatus?: string;
  scans?: any[];
  error?: string;
}> {
  try {
    const token = await getShiprocketToken();
    const cleanId = encodeURIComponent(identifier.trim());

    // Try tracking by AWB first
    const res = await fetch(`${SHIPROCKET_API_BASE}/courier/track/awb/${cleanId}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const json: any = await res.json();
    const trackData = json?.tracking_data;

    if (res.ok && trackData && trackData.track_status !== 0) {
      const awb = trackData.shipment_track?.[0]?.awb_code || cleanId;
      return {
        success: true,
        trackingUrl: `https://shiprocket.co/tracking/${awb}`,
        awb: awb,
        courierName: trackData.shipment_track?.[0]?.courier_name || 'Shiprocket Courier',
        currentStatus: trackData.shipment_track?.[0]?.current_status || 'In Transit',
        scans: trackData.shipment_track_activities || [],
      };
    }

    // Default fallback direct URL
    return {
      success: true,
      trackingUrl: `https://shiprocket.co/tracking/${cleanId}`,
      awb: cleanId,
      currentStatus: 'Dispatched',
    };
  } catch (err: any) {
    return {
      success: false,
      trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(identifier)}`,
      error: err.message,
    };
  }
}
