import React from 'react';
import { Download } from 'lucide-react';
import api from '../api/client';

export default function AdminCharts({
  reports,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onApplyFilter
}) {
  const hourly = reports?.today?.hourlySales || [];
  const maxRevenue = Math.max(1, ...hourly.map((h) => h.revenue || 0));
  const methods = reports?.today?.paymentMethods || {};
  const methodEntries = Object.entries(methods).filter(([, val]) => Number(val) > 0);
  const totalMethodVal = Math.max(
    1,
    methodEntries.reduce((sum, [, val]) => sum + Number(val || 0), 0)
  );

  const apiBase = api.defaults.baseURL || '/api';

  const handleExportCsv = async (type) => {
    const params = new URLSearchParams({ type });
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);

    const res = await api.get(`/reports/export?${params.toString()}`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `cafe-emerald-${type}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Date Filter & CSV Export Bar */}
      <div className="bg-[#0b241a] border border-white/10 rounded-2xl p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="report-start" className="block text-[10px] font-bold uppercase text-white/60 mb-1">
              From (IST)
            </label>
            <input
              id="report-start"
              type="date"
              value={startDate}
              onChange={(e) => onStartDateChange(e.target.value)}
              className="h-10 bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white"
            />
          </div>
          <div>
            <label htmlFor="report-end" className="block text-[10px] font-bold uppercase text-white/60 mb-1">
              To (IST)
            </label>
            <input
              id="report-end"
              type="date"
              value={endDate}
              onChange={(e) => onEndDateChange(e.target.value)}
              className="h-10 bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={onApplyFilter}
            className="h-10 px-4 rounded-xl bg-mintGreen text-[#071a12] font-bold text-xs hover:bg-[#88e7bd] transition"
          >
            Apply Filter
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExportCsv('orders')}
            className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Orders CSV
          </button>
          <button
            type="button"
            onClick={() => handleExportCsv('settlement')}
            className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Settlement CSV
          </button>
          <button
            type="button"
            onClick={() => handleExportCsv('refunds')}
            className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Refunds CSV
          </button>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Peak Hours Chart (IST) */}
        <div className="bg-[#0b241a] border border-white/10 rounded-3xl p-6">
          <h3 className="text-base font-bold text-white mb-1">Peak Hours (IST)</h3>
          <p className="text-xs text-white/60 mb-4">Hourly revenue distribution in Asia/Kolkata</p>
          <div className="h-44 flex items-end gap-1 pt-4">
            {hourly.map((h) => {
              const heightPct = Math.max(4, Math.round((h.revenue / maxRevenue) * 100));
              return (
                <div key={h.hour} className="flex-1 flex flex-col items-center group" title={`${h.hour}: ₹${h.revenue} (${h.orders} orders)`}>
                  <div className="w-full flex items-end justify-center h-36">
                    <div
                      className={`w-full rounded-t-sm transition-all ${
                        h.revenue > 0 ? 'bg-mintGreen group-hover:bg-[#88e7bd]' : 'bg-white/10'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[8px] text-white/50 mt-1">{h.hour.slice(0, 2)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment Method Split */}
        <div className="bg-[#0b241a] border border-white/10 rounded-3xl p-6">
          <h3 className="text-base font-bold text-white mb-1">Payment Method Split (Today)</h3>
          <p className="text-xs text-white/60 mb-4">Gross revenue by payment channel</p>
          {methodEntries.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-white/50">
              No completed payments recorded today yet.
            </div>
          ) : (
            <div className="space-y-3">
              {methodEntries.map(([method, amount]) => {
                const pct = Math.round((Number(amount) / totalMethodVal) * 100);
                return (
                  <div key={method}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-bold uppercase text-white">{method}</span>
                      <span className="text-mintGreen font-bold">
                        ₹{Number(amount).toFixed(2)} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full bg-mintGreen rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
