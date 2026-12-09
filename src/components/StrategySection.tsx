import React from 'react';

export const StrategySection: React.FC = () => {
  return (
    <section
      id="strategy"
      className="scroll-mt-16 border-b border-[#1E2532] bg-[#0B0F16]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-16 lg:py-20 space-y-10">
        <div className="max-w-2xl space-y-3">
          <h2
            className="text-2xl sm:text-3xl font-bold text-white tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            How Every Setup Is Prepared and Shared
          </h2>
          <p className="text-sm leading-relaxed text-[#A8B4C4]">
            No vague market calls or hindsight edits. Every shared trade follows a
            three-step framework published with explicit invalidation before execution.
          </p>
        </div>

        {/* Asymmetric Editorial Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 border border-[#1E2532] bg-[#0D1118] rounded-lg p-6 space-y-3">
            <h3 className="text-base font-semibold text-white">
              01. Session Liquidity &amp; Key Structure
            </h3>
            <p className="text-sm leading-relaxed text-[#A8B4C4]">
              Setups focus on high-volume London and New York killzones across EUR/USD,
              GBP/USD, USD/JPY, and XAU/USD. We wait for sweep-and-reclaim confirmation
              at higher-timeframe supply and demand levels before publishing an entry.
            </p>
          </div>

          <div className="lg:col-span-6 border border-[#1E2532] bg-[#0D1118] rounded-lg p-6 space-y-3">
            <h3 className="text-base font-semibold text-white">
              02. Fixed Invalidation &amp; Active Trade Scaling
            </h3>
            <p className="text-sm leading-relaxed text-[#A8B4C4]">
              Setups publish with an exact Stop Loss and TP1, TP2, or both—alongside
              optional suggested risk sizing—and track mid-trade running profits,
              partial closures, or breakeven stop moves transparently.
            </p>
          </div>

          <div className="lg:col-span-12 border border-[#1E2532] bg-[#0D1118] rounded-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h3 className="text-base font-semibold text-white">
                03. Instant Level Copying &amp; Social Transparency
              </h3>
              <p className="text-sm leading-relaxed text-[#A8B4C4]">
                Copy any active setup directly to your clipboard with one click, inspect
                full win/loss records in the Track Record section below, and follow our
                social channels for real-time mid-trade updates.
              </p>
            </div>
            <a
              href="#track-record"
              className="px-4 py-2.5 text-xs font-semibold bg-[#151D2B] hover:bg-[#1D273A] border border-[#263248] text-white rounded-md transition-colors whitespace-nowrap self-start md:self-auto"
            >
              Inspect Track Record
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
