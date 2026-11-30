import React, { useState, useEffect, useCallback } from 'react';
import { Truck, MapPin, CheckCircle2, AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { getBackendUrl } from '../utils/backendUrl';

interface DeliveryEstimatorProps {
  className?: string;
  onEstimateLoaded?: (data: DeliveryEstimateData) => void;
}

export interface DeliveryEstimateData {
  isServiceable: boolean;
  deliveryPincode: string;
  estimatedDeliveryDate: string | null;
  estimatedDays: number | null;
  cheapestRate: number | null;
  recommendedCourier: string | null;
  codAvailable: boolean;
  city?: string;
  state?: string;
}

export const DeliveryEstimator: React.FC<DeliveryEstimatorProps> = ({
  className = '',
  onEstimateLoaded,
}) => {
  const [pincode, setPincode] = useState(() => {
    try {
      return localStorage.getItem('tws_delivery_pincode') || '';
    } catch {
      return '';
    }
  });

  const [isLoading, setIsLoading] = useState(false);
  const [estimate, setEstimate] = useState<DeliveryEstimateData | null>(() => {
    try {
      const cached = localStorage.getItem('tws_cached_delivery_estimate');
      if (cached) return JSON.parse(cached);
    } catch {}
    return null;
  });
  const [error, setError] = useState<string | null>(null);

  const checkPincode = useCallback(
    async (pinToCheck: string) => {
      const cleanPin = pinToCheck.replace(/\D/g, '').slice(0, 6);
      if (cleanPin.length !== 6) {
        setError('Please enter a valid 6-digit Indian pincode.');
        return;
      }

      setIsLoading(true);
      setError(null);

      try {
        const backendUrl = getBackendUrl();
        const res = await fetch(`${backendUrl}/api/shipping/check-delivery?pincode=${cleanPin}`);
        const data = await res.json();

        if (!res.ok || !data.success) {
          setError(data.error || 'Unable to check delivery for this pincode.');
          setEstimate(null);
          return;
        }

        const estimateData: DeliveryEstimateData = {
          isServiceable: data.isServiceable,
          deliveryPincode: data.deliveryPincode,
          estimatedDeliveryDate: data.estimatedDeliveryDate,
          estimatedDays: data.estimatedDays,
          cheapestRate: data.cheapestRate,
          recommendedCourier: data.recommendedCourier,
          codAvailable: data.codAvailable,
          city: data.city,
          state: data.state,
        };

        setEstimate(estimateData);
        try {
          localStorage.setItem('tws_delivery_pincode', cleanPin);
          localStorage.setItem('tws_cached_delivery_estimate', JSON.stringify(estimateData));
        } catch {}

        if (onEstimateLoaded) {
          onEstimateLoaded(estimateData);
        }
      } catch (err: any) {
        setError('Unable to connect to delivery service. Please try again.');
      } finally {
        setIsLoading(false);
      }
    },
    [onEstimateLoaded]
  );

  // Auto-check on initial render if pincode is stored and valid
  useEffect(() => {
    if (pincode && pincode.length === 6 && !estimate) {
      checkPincode(pincode);
    }
  }, [pincode, estimate, checkPincode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    checkPincode(pincode);
  };

  const handleReset = () => {
    setEstimate(null);
    setError(null);
  };

  return (
    <div className={`bg-[#FAF8F3] rounded-xl p-4 border border-[#EAE4D9] text-xs space-y-3 ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-[#721B29] shrink-0" />
          <span className="font-bold uppercase tracking-wider text-[#242120] text-[11px]">
            Delivery Options & Timeline
          </span>
        </div>
        {estimate && (
          <button
            type="button"
            onClick={handleReset}
            className="text-[10px] font-semibold text-[#721B29] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            <span>Change</span>
          </button>
        )}
      </div>

      {/* Input or Result */}
      {!estimate ? (
        <form onSubmit={handleSubmit} className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <MapPin className="w-3.5 h-3.5 text-[#8C8276] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={pincode}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setPincode(val);
                  if (error) setError(null);
                }}
                placeholder="Enter 6-digit delivery pincode"
                className="w-full pl-9 pr-3 py-2 bg-white border border-[#D9CEBF] rounded-lg text-xs text-[#242120] placeholder-[#8C8276] focus:outline-none focus:border-[#721B29] transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || pincode.length !== 6}
              className="px-4 py-2 bg-[#721B29] hover:bg-[#5A1520] disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-medium text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Checking...</span>
                </>
              ) : (
                <span>Check</span>
              )}
            </button>
          </div>

          {error && (
            <p className="text-[11px] text-red-600 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <p className="text-[10px] text-[#736B63]">
            Estimated dispatch within 24–48 hours directly from our boutique.
          </p>
        </form>
      ) : (
        <div className="space-y-2.5">
          {estimate.isServiceable ? (
            <>
              {/* Delivery ETA line */}
              <div className="flex items-start gap-2 bg-white p-3 rounded-lg border border-[#EAE4D9]">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#242120]">
                    Estimated Delivery by{' '}
                    <span className="text-[#721B29]">
                      {estimate.estimatedDeliveryDate ||
                        `in ${estimate.estimatedDays || 3} business days`}
                    </span>
                  </p>
                  {estimate.city && (
                    <p className="text-[11px] text-[#736B63]">
                      Delivering to{' '}
                      <strong>
                        {estimate.city}
                        {estimate.state ? `, ${estimate.state}` : ''}
                      </strong>{' '}
                      ({estimate.deliveryPincode})
                    </p>
                  )}
                </div>
              </div>

              {/* Service Badges */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded text-[10px] font-bold">
                  {estimate.cheapestRate ? `Shipping: ₹${estimate.cheapestRate}` : 'Express Courier Available'}
                </span>
                {estimate.codAvailable && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-200 rounded text-[10px] font-medium">
                    Cash On Delivery Available
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-start gap-2 bg-red-50 p-3 rounded-lg border border-red-200 text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold">Currently Not Serviceable</p>
                <p className="text-[11px] text-red-700 mt-0.5">
                  Courier service is not available for pincode {estimate.deliveryPincode}. Please try another pincode or contact support.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
