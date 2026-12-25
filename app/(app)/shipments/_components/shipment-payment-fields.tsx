"use client";

import { getTransportNoteContactPhone } from "@/lib/transport-notes";

function AmountField({ label, value, disabled, remaining, onChange }: {
  label: string;
  value: number;
  disabled?: boolean;
  remaining: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <label className="block text-sm font-bold text-slate-700">
        {label}
        <input
          type="text"
          inputMode="numeric"
          placeholder="0"
          value={value ? value.toLocaleString("en-US") : ""}
          // Kip has no decimals, so "." and "," are thousands separators: "127.000" means 127000.
          onChange={(event) => onChange(Number(event.target.value.replace(/\D/g, "").slice(0, 13)) || 0)}
          disabled={disabled}
          className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-orange-500"
        />
      </label>
      {!disabled && remaining > 0 ? (
        <button
          type="button"
          aria-label={`${label}: ໃສ່ຍອດທີ່ເຫຼືອ`}
          onClick={() => onChange(Math.round((value + remaining) * 100) / 100)}
          className="mt-1.5 text-xs font-bold text-sky-700 underline"
        >
          ໃສ່ຍອດທີ່ເຫຼືອ
        </button>
      ) : null}
    </div>
  );
}

/** Transfer, cash and (for transport) COD amounts, which together may not exceed the outstanding balance. */
export function ShipmentPaymentFields({ outstanding, transfer, cash, cod, showCod, disabled, onTransferChange, onCashChange, onCodChange }: {
  outstanding: number;
  transfer: number;
  cash: number;
  cod: number;
  showCod: boolean;
  disabled?: boolean;
  onTransferChange: (value: number) => void;
  onCashChange: (value: number) => void;
  onCodChange: (value: number) => void;
}) {
  const received = transfer + cash;
  const remaining = Math.round((outstanding - received - (showCod ? cod : 0)) * 100) / 100;
  const format = (value: number) => `${value.toLocaleString("en-US")} ກີບ`;
  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <div className="text-sm font-black text-slate-900">
        {showCod ? "ຈຳນວນເງິນຄ້າງມັດຈຳທີ່ເກັບຕອນຝາກຂົນສົ່ງ" : "ຈຳນວນເງິນທີ່ຮັບຕອນນີ້"}
      </div>
      <div className={`mt-3 grid gap-4 ${showCod ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <AmountField label="ເງິນໂອນ (ກີບ)" value={transfer} disabled={disabled} remaining={remaining} onChange={onTransferChange} />
        <AmountField label="ເງິນສົດ (ກີບ)" value={cash} disabled={disabled} remaining={remaining} onChange={onCashChange} />
        {showCod ? <AmountField label="ເກັບ COD (ກີບ)" value={cod} disabled={disabled} remaining={remaining} onChange={onCodChange} /> : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-200 pt-3 text-sm font-bold text-slate-600">
        <span>ຮັບຕອນນີ້: {format(received)}</span>
        {showCod ? <span>COD: {format(cod)}</span> : null}
        <span className={remaining < 0 ? "text-rose-700" : undefined}>
          {remaining < 0 ? `ເກີນຍອດຄ້າງ: ${format(-remaining)}` : `ຍັງເຫຼືອ: ${format(remaining)}`}
        </span>
      </div>
      {showCod ? (
        <p className="mt-2 text-xs text-slate-600">
          COD ຍັງບໍ່ນັບເປັນເງິນທີ່ຮັບແລ້ວ. ເບີຮ້ານໃນໃບບິນ: <strong>{getTransportNoteContactPhone(cod > 0)}</strong>
        </p>
      ) : null}
    </div>
  );
}
