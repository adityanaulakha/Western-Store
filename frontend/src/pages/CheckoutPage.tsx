import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { STORE_INFO } from '../data/mockData';
import { SEOHead } from '../components/common/SEOHead';
import { getOptimizedImageUrl, FALLBACK_PRODUCT_IMAGE } from '../utils/imageUtils';
import { getCashfreeInstance } from '../utils/cashfree';
import { generateOrderId, generateOrderNumber } from '../utils/orderId';
import {
  ShieldCheck,
  CreditCard,
  Send,
  Lock,
  ArrowLeft,
  Truck,
  AlertCircle,
  Sparkles,
  ShoppingBag,
  CheckCircle2,
  Phone,
  User,
  MapPin,
  Mail,
  Loader2,
  Plus,
  Check,
  Edit2,
} from 'lucide-react';
import { CartItem } from '../types';
import {
  getDefaultAddress,
  loadCustomerProfile,
  loadSavedAddresses,
  addOrderAddress,
  lookupPincode,
  SavedAddress,
} from '../utils/customerProfile';
import { getBackendUrl } from '../utils/backendUrl';

export const CheckoutPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const {
    cart,
    cartSubtotal,
    clearCart,
    currentUser,
    orders,
    setLastPlacedOrder,
    addOrder,
  } = useStore();

  const orderSubmittedRef = React.useRef(false);

  // Check if this is an isolated "Buy Now" checkout (single item, does not touch shopping cart)
  const buyNowItem: CartItem | null = (location.state as any)?.buyNowItem || null;
  const isBuyNow = Boolean(buyNowItem);

  const activeItems: CartItem[] = isBuyNow && buyNowItem ? [buyNowItem] : cart;
  const activeSubtotal = isBuyNow && buyNowItem
    ? buyNowItem.price * buyNowItem.quantity
    : cartSubtotal;

  // Saved Addresses State
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(() => {
    return loadSavedAddresses(currentUser?.id);
  });
  const [selectedAddressId, setSelectedAddressId] = useState<string | 'new'>('new');
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [isEditingAddress, setIsEditingAddress] = useState(false);

  // Form State — NO predefined / hardcoded values
  const [formData, setFormData] = useState({
    name: currentUser?.name || '',
    phone: '',
    email: currentUser?.email || '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    notes: '',
  });

  const [agreedToPolicies, setAgreedToPolicies] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [shippingEstimate, setShippingEstimate] = useState<any>(() => {
    try {
      const cached = localStorage.getItem('tws_cached_delivery_estimate');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [isCheckingShipping, setIsCheckingShipping] = useState(false);

  const currentShippingFee = (() => {
    const fee = Number(shippingEstimate?.shippingFee);
    return Number.isFinite(fee) && fee > 0 ? fee : 0;
  })();
  const totalPayable = activeSubtotal + currentShippingFee;

  const hasInitializedAddressRef = React.useRef(false);

  // Hydrate saved addresses from storage, profile, and previous orders
  useEffect(() => {
    let addresses = loadSavedAddresses(currentUser?.id);

    // If past orders exist in history, extract and save their addresses for instant reuse
    if (orders && orders.length > 0) {
      let updated = false;
      orders.forEach((ord) => {
        const addrText = ord.address || (ord as any).shipping_address?.address || (ord as any).shippingAddress?.address;
        const pinText = ord.pincode || (ord as any).shipping_address?.pincode || (ord as any).shippingAddress?.pincode;
        if (addrText && pinText) {
          addOrderAddress(
            {
              name: ord.customerName || (ord as any).customer_name || 'Customer',
              phone: ord.phone || (ord as any).customer_phone || '',
              address: addrText,
              city: ord.city || (ord as any).shipping_address?.city || '',
              state: ord.state || (ord as any).shipping_address?.state || '',
              pincode: pinText,
              label: 'Previous Order Address',
            },
            currentUser?.id
          );
          updated = true;
        }
      });
      if (updated) {
        addresses = loadSavedAddresses(currentUser?.id);
      }
    }

    setSavedAddresses(addresses);

    if (!hasInitializedAddressRef.current) {
      hasInitializedAddressRef.current = true;
      if (addresses.length > 0) {
        const defaultOrFirst = addresses.find((a) => a.isDefault) || addresses[0];
        setSelectedAddressId(defaultOrFirst.id);
        setIsEditingAddress(false);
        setFormData((prev) => ({
          ...prev,
          name: defaultOrFirst.name || prev.name,
          phone: defaultOrFirst.phone || prev.phone,
          address: defaultOrFirst.address || prev.address,
          city: defaultOrFirst.city || '',
          state: defaultOrFirst.state || '',
          pincode: defaultOrFirst.pincode || '',
        }));
      } else {
        setSelectedAddressId('new');
        setIsEditingAddress(true);
        if (currentUser?.id) {
          const profile = loadCustomerProfile(currentUser.id);
          if (profile) {
            setFormData((prev) => ({
              ...prev,
              name: profile.name || prev.name,
              phone: profile.phone || prev.phone,
              email: profile.email || prev.email,
            }));
          }
        }
      }
    }
  }, [currentUser?.id, orders]);

  // Check Shiprocket shipping rates & auto-detect City and State when 6-digit pincode is present
  useEffect(() => {
    const pin = (formData.pincode || '').replace(/\D/g, '').slice(0, 6);
    if (pin.length === 6) {
      let cancelled = false;
      setIsCheckingShipping(true);
      setIsDetectingLocation(true);
      const backendUrl = getBackendUrl();

      // 1. Fetch Shiprocket serviceability & rates
      fetch(`${backendUrl}/api/shipping/calculate-rates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pincode: pin,
          items: activeItems,
          subtotal: activeSubtotal,
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (!cancelled && data.success) {
            setShippingEstimate(data);
            if (data.city || data.state) {
              setFormData((prev) => ({
                ...prev,
                city: data.city || prev.city,
                state: data.state || prev.state,
              }));
            }
            try {
              localStorage.setItem('tws_delivery_pincode', pin);
              localStorage.setItem('tws_cached_delivery_estimate', JSON.stringify(data));
            } catch {}
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsCheckingShipping(false);
        });

      // 2. Also run postal API lookup to guarantee City & State resolution even if courier data is partial
      lookupPincode(pin)
        .then((res) => {
          if (!cancelled && res && (res.city || res.state)) {
            setFormData((prev) => ({
              ...prev,
              city: res.city || prev.city,
              state: res.state || prev.state,
            }));
          }
        })
        .finally(() => {
          if (!cancelled) setIsDetectingLocation(false);
        });

      return () => {
        cancelled = true;
      };
    } else {
      if (selectedAddressId === 'new') {
        setShippingEstimate(null);
      }
    }
  }, [formData.pincode, activeItems.length, activeSubtotal, selectedAddressId]);

  // If user arrives at checkout with 0 items, redirect to cart or shop
  useEffect(() => {
    if (orderSubmittedRef.current) return;
    if (!isBuyNow && cart.length === 0) {
      navigate('/cart', { replace: true });
    }
  }, [isBuyNow, cart.length, navigate]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    if (errorMessage) setErrorMessage('');
  };

  const handleSelectAddress = (addr: SavedAddress) => {
    setSelectedAddressId(addr.id);
    setIsEditingAddress(false);
    setFormData((prev) => ({
      ...prev,
      name: addr.name || prev.name,
      phone: addr.phone || prev.phone,
      address: addr.address,
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
    }));
  };

  const handleAddNewAddress = () => {
    setSelectedAddressId('new');
    setIsEditingAddress(true);
    setFormData((prev) => ({
      ...prev,
      address: '',
      city: '',
      state: '',
      pincode: '',
      notes: '',
    }));
    setShippingEstimate(null);
  };

  const handleCashfreePayment = async (orderId: string, orderNumber: string) => {
    // Save address for future checkouts
    try {
      if (formData.address && formData.pincode) {
        addOrderAddress(
          {
            name: formData.name,
            phone: formData.phone,
            address: formData.address,
            city: formData.city,
            state: formData.state,
            pincode: formData.pincode,
            label: 'Delivery Address',
          },
          currentUser?.id
        );
      }
    } catch {}
    const configuredMode = import.meta.env.VITE_CASHFREE_MODE?.toLowerCase();
    const cashfreeMode: 'sandbox' | 'production' =
      configuredMode === 'production'
        ? 'production'
        : configuredMode === 'sandbox'
        ? 'sandbox'
        : import.meta.env.PROD
        ? 'production'
        : 'sandbox';
    const cashfree = await getCashfreeInstance(cashfreeMode);
    if (!cashfree) {
      throw new Error('Cashfree SDK could not be loaded. Please check your internet connection and try again.');
    }

    const backendUrl = getBackendUrl();

    // 1. Create order on backend
    const res = await fetch(`${backendUrl}/api/payments/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: activeItems,
        formData,
        userId: currentUser?.id || null,
        orderId,
        orderNumber,
        isBuyNow,
        shippingFee: currentShippingFee,
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to initialize payment.');
    }

    const { paymentSessionId, cfOrderId } = data;
    if (!paymentSessionId) {
      throw new Error('Payment session was not generated. Please try again.');
    }

    const pendingOrder: any = {
      id: orderId,
      orderNumber,
      createdAt: new Date().toISOString(),
      userId: currentUser?.id,
      userEmail: currentUser?.email || formData.email,
      customerName: formData.name,
      phone: formData.phone,
      email: formData.email,
      address: formData.address,
      city: formData.city,
      state: formData.state,
      pincode: formData.pincode,
      notes: formData.notes,
      items: activeItems.map((item) => ({
        id: item.id || `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: item.productId,
        title: item.product.title,
        image: item.product.images?.[0] || '',
        size: item.size,
        color: item.color,
        quantity: item.quantity,
        price: item.price,
        product: item.product,
      })),
      subtotal: activeSubtotal,
      shippingFee: currentShippingFee,
      total: totalPayable,
      paymentMethod: 'cashfree' as const,
      status: 'Paid' as const,
    };

    // Stash pending order in localStorage for instant hydration on 3DS card redirect
    try {
      localStorage.setItem('tws_pending_order', JSON.stringify(pendingOrder));
    } catch {}

    // 2. Open Cashfree Drop-in Checkout modal
    const result = await cashfree.checkout({
      paymentSessionId,
      redirectTarget: '_modal',
    });

    // Handle full-page redirect (e.g. 3DS bank challenge)
    if (result.redirect) {
      orderSubmittedRef.current = true;
      if (!isBuyNow) {
        clearCart();
      }
      return;
    }

    // 3. User submitted payment or closed modal after QR scan -> authoritative verify
    try {
      const verifyRes = await fetch(`${backendUrl}/api/payments/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: cfOrderId || orderNumber,
          orderId,
        }),
      });

      const verifyData = await verifyRes.json();

      if (verifyRes.ok && verifyData.verified) {
        orderSubmittedRef.current = true;
        const confirmedOrder = {
          ...pendingOrder,
          id: verifyData.orderId || orderId,
          orderNumber: verifyData.orderNumber || orderNumber,
          status: 'Paid' as const,
          paymentMethod: 'cashfree' as const,
        };

        // Sync to StoreContext and persistent storage
        addOrder(confirmedOrder);
        setLastPlacedOrder(confirmedOrder);
        try {
          localStorage.removeItem('tws_pending_order');
        } catch {}

        if (!isBuyNow) {
          clearCart();
        }

        // Navigate to canonical order confirmation URL
        navigate(`/order-confirmation/${orderNumber}`, {
          state: { order: confirmedOrder },
        });
        return;
      }

      // If backend reports not paid and SDK returned error/close
      if (result.error) {
        setIsProcessing(false);
        setErrorMessage(result.error.message || 'Payment was not completed. You can try again.');
        return;
      }

      throw new Error(verifyData.message || verifyData.error || 'Payment verification is pending or failed.');
    } catch (err: any) {
      console.error('[Payment Verification Error]', err);
      setErrorMessage(err.message || 'Payment confirmation failed. If amount was debited, our team will verify and update your order.');
      setIsProcessing(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!agreedToPolicies) {
      setErrorMessage('Please accept the Refund, Privacy, and Terms policies to continue.');
      return;
    }

    if (!formData.name.trim() || !formData.phone.trim() || !formData.address.trim() || !formData.pincode.trim()) {
      setErrorMessage('Please fill in all required shipping address fields.');
      return;
    }

    // Save address immediately so subsequent orders remember it
    try {
      addOrderAddress(
        {
          name: formData.name.trim(),
          phone: formData.phone.trim(),
          address: formData.address.trim(),
          city: formData.city.trim(),
          state: formData.state.trim(),
          pincode: formData.pincode.trim(),
          label: 'Delivery Address',
        },
        currentUser?.id
      );
    } catch {}

    setIsProcessing(true);

    const orderNumber = generateOrderNumber();
    const orderId = generateOrderId();

    try {
      await handleCashfreePayment(orderId, orderNumber);
    } catch (err: any) {
      console.error('[Checkout Submission Error]', err);
      setErrorMessage(err.message || 'Payment could not be completed. Please try again.');
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] py-6 sm:py-12">
      <SEOHead
        title="Secure Checkout | The Western Store Kurukshetra"
        description="Complete your order for handcrafted ethnic wear and designer western coordinates."
        noIndex={true}
      />

      <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8">
        {/* Back Link */}
        <div className="mb-6 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#736B63] hover:text-[#721B29] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to browsing</span>
          </button>

          {isBuyNow && (
            <span className="text-xs font-bold text-[#721B29] bg-[#721B29]/10 px-3 py-1 rounded-full border border-[#721B29]/20 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#B8860B]" />
              <span>Direct Buy Now Checkout</span>
            </span>
          )}
        </div>

        <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <h1 className="font-serif text-2xl sm:text-4xl font-bold text-[#242120] tracking-tight">
            Checkout & Shipping
          </h1>
        </div>

        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Notice</p>
              <p className="mt-0.5 leading-relaxed">{errorMessage}</p>
            </div>
          </motion.div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Form & Payment Selection (7 cols) */}
          <form onSubmit={handleSubmitOrder} className="lg:col-span-7 space-y-6">
            {/* Step 1: Customer & Delivery Details */}
            <div className="bg-white border border-[#EAE4D9] rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-[#F4EFE6] pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-[#721B29] text-white text-xs font-bold flex items-center justify-center">
                    1
                  </div>
                  <h2 className="font-serif text-base font-bold text-[#242120]">
                    Shipping & Contact Details
                  </h2>
                </div>
                {savedAddresses.length > 0 && selectedAddressId !== 'new' && (
                  <button
                    type="button"
                    onClick={() => setIsEditingAddress(!isEditingAddress)}
                    className="text-xs font-semibold text-[#721B29] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>{isEditingAddress ? 'Done Editing' : 'Edit Selected'}</span>
                  </button>
                )}
              </div>

              {/* Saved Addresses Selector (shown whenever previous orders or saved addresses exist) */}
              {savedAddresses.length > 0 && (
                <div className="space-y-2.5 pb-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#4A453E]">
                      Select Delivery Address:
                    </span>
                    <button
                      type="button"
                      onClick={handleAddNewAddress}
                      className={`text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                        selectedAddressId === 'new'
                          ? 'text-[#721B29] underline'
                          : 'text-[#721B29] hover:underline'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Deliver to New Address</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {savedAddresses.map((addr) => {
                      const isSelected = selectedAddressId === addr.id;
                      return (
                        <div
                          key={addr.id}
                          onClick={() => handleSelectAddress(addr)}
                          className={`p-3.5 rounded-xl border text-xs cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[#721B29] bg-[#FAF8F3] shadow-xs ring-1 ring-[#721B29]'
                              : 'border-[#EAE4D9] bg-white hover:border-[#D9CEBF]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 mb-1">
                            <span className="font-bold text-[#242120] truncate">
                              {addr.name || 'Saved Address'}
                            </span>
                            {isSelected ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#721B29] bg-[#721B29]/10 px-2 py-0.5 rounded-full shrink-0">
                                <CheckCircle2 className="w-3 h-3" /> Selected
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#A39B8F] shrink-0">Use Address</span>
                            )}
                          </div>
                          <p className="text-[#5C544B] leading-relaxed line-clamp-2">
                            {addr.address}
                          </p>
                          <p className="text-[#736B63] mt-1 font-medium">
                            {addr.city}{addr.state ? `, ${addr.state}` : ''} — <strong className="text-[#242120]">{addr.pincode}</strong>
                          </p>
                          {addr.phone && (
                            <p className="text-[11px] text-[#A39B8F] mt-1">
                              Phone: {addr.phone}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {/* Add New Address Card */}
                    <div
                      onClick={handleAddNewAddress}
                      className={`p-3.5 rounded-xl border-2 border-dashed text-xs cursor-pointer flex flex-col items-center justify-center text-center transition-all min-h-[96px] ${
                        selectedAddressId === 'new'
                          ? 'border-[#721B29] bg-[#FAF8F3] text-[#721B29]'
                          : 'border-[#D9CEBF] hover:border-[#721B29] text-[#736B63] hover:text-[#721B29]'
                      }`}
                    >
                      <Plus className="w-5 h-5 mb-0.5 text-[#721B29]" />
                      <span className="font-bold">Add New Address</span>
                      <span className="text-[10px] text-[#A39B8F]">Deliver to another location</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Address Form Fields (shown when adding new address, editing, or when no saved addresses exist) */}
              {(selectedAddressId === 'new' || isEditingAddress || savedAddresses.length === 0) && (
                <div className="space-y-4 pt-2 border-t border-[#F4EFE6]">
                  {selectedAddressId === 'new' && savedAddresses.length > 0 && (
                    <div className="text-xs font-bold text-[#721B29] bg-[#721B29]/5 px-3 py-2 rounded-lg border border-[#721B29]/15 flex items-center gap-1.5">
                      <Plus className="w-4 h-4" />
                      <span>Enter details for your new delivery address</span>
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-[#4A453E] mb-1">
                        Full Name <span className="text-[#721B29]">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          name="name"
                          required
                          placeholder="Recipient Full Name"
                          value={formData.name}
                          onChange={handleChange}
                          className="w-full px-3.5 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#FAF8F3] focus:outline-none focus:border-[#721B29] pl-9"
                        />
                        <User className="w-4 h-4 text-[#A39B8F] absolute left-3 top-3" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A453E] mb-1">
                        Phone / WhatsApp <span className="text-[#721B29]">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type="tel"
                          name="phone"
                          required
                          placeholder="10-digit mobile number"
                          value={formData.phone}
                          onChange={handleChange}
                          className="w-full px-3.5 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#FAF8F3] focus:outline-none focus:border-[#721B29] pl-9"
                        />
                        <Phone className="w-4 h-4 text-[#A39B8F] absolute left-3 top-3" />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#4A453E] mb-1">
                      Email Address (for invoice & tracking updates)
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        name="email"
                        placeholder="email@example.com"
                        value={formData.email}
                        onChange={handleChange}
                        className="w-full px-3.5 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#FAF8F3] focus:outline-none focus:border-[#721B29] pl-9"
                      />
                      <Mail className="w-4 h-4 text-[#A39B8F] absolute left-3 top-3" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#4A453E] mb-1">
                      Street Address & House / Flat No. <span className="text-[#721B29]">*</span>
                    </label>
                    <div className="relative">
                      <textarea
                        name="address"
                        required
                        rows={2}
                        placeholder="House / Flat No., Building, Street Name, Landmark"
                        value={formData.address}
                        onChange={handleChange}
                        className="w-full px-3.5 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#FAF8F3] focus:outline-none focus:border-[#721B29] pl-9 resize-none"
                      />
                      <MapPin className="w-4 h-4 text-[#A39B8F] absolute left-3 top-3" />
                    </div>
                  </div>

                  {/* PIN Code first + Auto-detected City and State */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-[#4A453E]">
                          PIN Code <span className="text-[#721B29]">*</span>
                        </label>
                        {isDetectingLocation && (
                          <span className="text-[10px] text-[#721B29] flex items-center gap-1 font-medium">
                            <Loader2 className="w-2.5 h-2.5 animate-spin" /> Detecting...
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="pincode"
                        required
                        maxLength={6}
                        placeholder="6-digit PIN Code"
                        value={formData.pincode}
                        onChange={handleChange}
                        className="w-full px-3 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#FAF8F3] focus:outline-none focus:border-[#721B29] font-medium"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-[#4A453E]">
                          City / Town <span className="text-[#721B29]">*</span>
                        </label>
                        {formData.city && (
                          <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            Auto-selected
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="city"
                        required
                        placeholder={isDetectingLocation ? 'Detecting...' : 'Auto-filled via PIN'}
                        value={formData.city}
                        onChange={handleChange}
                        className="w-full px-3 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#F8F5EE] text-[#242120] font-medium focus:outline-none focus:border-[#721B29]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-[#4A453E]">
                          State <span className="text-[#721B29]">*</span>
                        </label>
                        {formData.state && (
                          <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            Auto-selected
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="state"
                        required
                        placeholder={isDetectingLocation ? 'Detecting...' : 'Auto-filled via PIN'}
                        value={formData.state}
                        onChange={handleChange}
                        className="w-full px-3 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#F8F5EE] text-[#242120] font-medium focus:outline-none focus:border-[#721B29]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#4A453E] mb-1">
                      Customization Note / Fitting instructions (optional)
                    </label>
                    <input
                      type="text"
                      name="notes"
                      placeholder="e.g. Please shorten saree fall / gift packaging"
                      value={formData.notes}
                      onChange={handleChange}
                      className="w-full px-3.5 py-2.5 text-xs border border-[#D9CEBF] rounded-xl bg-[#FAF8F3] focus:outline-none focus:border-[#721B29]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Payment Method Selection */}
            <div className="bg-white border border-[#EAE4D9] rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-[#F4EFE6] pb-3">
                <div className="w-6 h-6 rounded-full bg-[#721B29] text-white text-xs font-bold flex items-center justify-center">
                  2
                </div>
                <h2 className="font-serif text-base font-bold text-[#242120]">
                  Payment Method
                </h2>
              </div>

              <div className="p-4 rounded-xl border border-[#D9CEBF] bg-white space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#242120] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#721B29]" />
                    <span>Online Payment</span>
                  </span>
                  <span className="text-[11px] font-medium text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                    Secure &amp; Verified
                  </span>
                </div>
                <p className="text-xs text-[#5C544B] leading-relaxed">
                  UPI (Google Pay, PhonePe, Paytm), Credit &amp; Debit Cards, or Net Banking.
                </p>
              </div>
            </div>

            {/* Step 3: Terms & Policy Acknowledgment */}
            <div className="bg-[#FAF8F3] border border-[#EAE4D9] rounded-xl p-4 space-y-3 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={agreedToPolicies}
                  onChange={(e) => setAgreedToPolicies(e.target.checked)}
                  className="mt-0.5 text-[#721B29] rounded focus:ring-[#721B29]"
                />
                <span className="text-[#5C544B] leading-relaxed">
                  I acknowledge and accept the{' '}
                  <Link to="/refund-policy" target="_blank" className="font-bold text-[#721B29] underline">
                    Refund &amp; Cancellation Policy
                  </Link>
                  ,{' '}
                  <Link to="/privacy-policy" target="_blank" className="font-bold text-[#721B29] underline">
                    Privacy Policy
                  </Link>
                  , and{' '}
                  <Link to="/terms-and-conditions" target="_blank" className="font-bold text-[#721B29] underline">
                    Terms &amp; Conditions
                  </Link>
                  .
                </span>
              </label>
            </div>

            {/* Submit CTA */}
            <button
              id="checkout-submit-btn"
              type="submit"
              disabled={isProcessing}
              className="w-full py-4 px-6 bg-[#721B29] hover:bg-[#5B1520] text-white font-bold text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Processing Your Order...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-[#E6C280]" />
                  <span>Pay ₹{totalPayable.toLocaleString('en-IN')} via Cashfree</span>
                </>
              )}
            </button>
          </form>

          {/* Right Column: Order Summary (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#EAE4D9] rounded-2xl p-5 sm:p-6 shadow-sm space-y-4 sticky top-28">
              <h2 className="font-serif text-base font-bold text-[#242120] border-b border-[#F4EFE6] pb-3">
                Order Summary ({activeItems.length} {activeItems.length === 1 ? 'item' : 'items'})
              </h2>

              {/* Items List */}
              <div className="divide-y divide-[#F4EFE6] max-h-72 overflow-y-auto pr-1">
                {activeItems.map((item) => (
                  <div key={item.id} className="py-3 flex items-center gap-3 first:pt-0 last:pb-0">
                    <img
                      src={getOptimizedImageUrl(item.product.images[0], 140, 80)}
                      alt={item.product.title}
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = FALLBACK_PRODUCT_IMAGE;
                      }}
                      className="w-14 h-18 object-cover object-top rounded-sm border border-[#EAE4D9] bg-[#F4EFE6] shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-serif text-xs font-bold text-[#242120] truncate">
                        {item.product.title}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-[#736B63] mt-0.5">
                        <span>Size: <strong className="text-[#242120]">{item.size || 'Free Size'}</strong></span>
                        <span>•</span>
                        <span>Qty: <strong className="text-[#242120]">{item.quantity}</strong></span>
                      </div>
                      <p className="font-sans text-xs font-bold text-[#721B29] mt-1">
                        ₹{(item.product.price * item.quantity).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Price Breakdown */}
              <div className="border-t border-[#EAE4D9] pt-4 space-y-2 text-xs text-[#5C544B]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-bold text-[#242120]">₹{activeSubtotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span>Shipping Charges</span>
                  {isCheckingShipping ? (
                    <span className="text-[11px] text-[#736B63] flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin text-[#721B29]" /> Calculating...
                    </span>
                  ) : currentShippingFee > 0 ? (
                    <span className="font-bold text-[#242120]">₹{currentShippingFee.toLocaleString('en-IN')}</span>
                  ) : (
                    <span className="text-[11px] text-[#8C8276]">Calculated via PIN</span>
                  )}
                </div>
                <div className="flex justify-between">
                  <span>Estimated Dispatch</span>
                  <span className="font-semibold text-[#242120]">Within 24-48 Hours</span>
                </div>

                {/* Estimated Delivery Timeline */}
                {shippingEstimate?.isServiceable && (
                  <div className="bg-[#FAF8F3] p-3 rounded-lg border border-[#EAE4D9] space-y-1 my-2">
                    <div className="flex items-center gap-1.5 text-xs text-[#242120]">
                      <Truck className="w-3.5 h-3.5 text-[#721B29] shrink-0" />
                      <span>
                        Estimated Delivery by:{' '}
                        <strong className="text-[#721B29]">
                          {shippingEstimate.estimatedDeliveryDate || `in ${shippingEstimate.estimatedDays || 3} business days`}
                        </strong>
                      </span>
                    </div>
                    {shippingEstimate.city && (
                      <p className="text-[11px] text-[#736B63] pl-5">
                        Delivering to {shippingEstimate.city}
                        {shippingEstimate.state ? `, ${shippingEstimate.state}` : ''} ({shippingEstimate.pincode})
                      </p>
                    )}
                  </div>
                )}

                {isCheckingShipping && (
                  <div className="text-[11px] text-[#736B63] flex items-center gap-1.5 py-1">
                    <Loader2 className="w-3 h-3 animate-spin text-[#721B29]" />
                    <span>Calculating delivery timeline...</span>
                  </div>
                )}

                <div className="pt-3 border-t border-[#EAE4D9] flex justify-between font-bold text-base text-[#242120]">
                  <span>Total Payable</span>
                  <span className="text-[#721B29]">₹{totalPayable.toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* Trust Badge */}
              <div className="pt-2 border-t border-[#EAE4D9] space-y-2 text-[11px] text-[#736B63]">
                <div className="flex items-center gap-2 text-emerald-800 font-semibold">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>100% Authentic Handcrafted Quality</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[#721B29]" />
                  <span>Courier tracking link sent on WhatsApp/SMS</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
