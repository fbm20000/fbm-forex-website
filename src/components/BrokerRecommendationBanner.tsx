import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export const BrokerRecommendationBanner: React.FC = () => {
  return (
    <section
      id="broker"
      aria-label="Recommended Broker"
      className="fbm-home-broker scroll-mt-16 border-b border-[#1E2532] bg-[#0B1018]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[#10B981]">
              Recommended Broker · Exness
            </span>
            <span className="text-[#4B586E]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#8B97A8]">
              0.0-pip Raw Spreads · Instant Withdrawals · Swap-Free Gold &amp; Majors
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h2 className="text-sm sm:text-base font-bold text-white">
              Trade fbm forex Setups on Exness
            </h2>
            <p className="text-xs text-[#A8B4C4]">
              Built for tight entries on Gold (XAUUSD), EURUSD, and BTCUSD with fast execution and 24/7 payouts.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col sm:items-center lg:items-end gap-1.5 shrink-0">
          <a
            href="https://one.exnessonelink.com/a/swx16of88w"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-white rounded-md transition-colors whitespace-nowrap"
          >
            Open Exness Account
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
          <span className="text-[11px] text-[#6E7B8F]">
            Partner referral link · Leveraged CFDs carry risk.
          </span>
        </div>
      </div>
    </section>
  );
};
