import React from 'react';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-[#090C11] py-12">
      <div className="max-w-[1200px] mx-auto px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 border-b border-[#1E2532] pb-8">
          <a href="#top" className="text-base font-bold tracking-tight text-white">
            fbm forex
          </a>

          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-6 text-xs text-[#8B97A8]">
            <a href="#trades" className="hover:text-white transition-colors">
              Shared Trades
            </a>
            <a href="#live-chat" className="hover:text-white transition-colors">
              Live Q&amp;A
            </a>
            <a href="#strategy" className="hover:text-white transition-colors">
              Methodology
            </a>
            <a href="#track-record" className="hover:text-white transition-colors">
              Track Record
            </a>
            <a href="#socials" className="hover:text-white transition-colors">
              Socials
            </a>
          </nav>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs text-[#6E7B8F]">
          <p className="max-w-2xl leading-relaxed">
            Risk Notice: Foreign exchange trading involves substantial risk of loss.
            Shared trade setups on fbm forex are published for educational and
            informational purposes only.
          </p>
          <span className="shrink-0">© 2026 fbm forex</span>
        </div>
      </div>
    </footer>
  );
};
