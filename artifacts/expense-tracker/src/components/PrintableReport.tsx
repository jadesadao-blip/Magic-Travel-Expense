import React from "react";
import { format } from "date-fns";
import type { TripSummary } from "@workspace/api-client-react";
import { categoryLabel } from "@/lib/utils";

const STORAGE_PREFIX = `${import.meta.env.BASE_URL}api/storage`.replace(/\/{2,}/g, "/");

function storageUrl(fileUrl: string): string {
  return `${STORAGE_PREFIX}${fileUrl}`;
}

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";

function balanceLabel(type: string): string {
  if (type === "REFUND") return "ສົ່ງເງິນຄືນບໍລິສັດ";
  if (type === "REIMBURSE") return "ບໍລິສັດຈ່າຍຄືນໃຫ້";
  return "ພໍດີ";
}

export default function PrintableReport({ summary }: { summary: TripSummary }) {
  return (
    <div className="print-report hidden print:block text-black">
      <div className="mb-6 border-b-2 border-black pb-3">
        <h1 className="text-2xl font-bold">ລາຍງານຄ່າໃຊ້ຈ່າຍການເດີນທາງ</h1>
        <p className="text-lg font-semibold mt-1">{summary.tripName}</p>
        <p className="text-sm">ຜູ້ເດີນທາງ: {summary.ownerName}</p>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="border border-black p-3">
          <div className="text-xs">ງົບປະມານລວມ</div>
          <div className="text-lg font-bold">{formatMoney(summary.totalBudget)}</div>
        </div>
        <div className="border border-black p-3">
          <div className="text-xs">ຈ່າຍໄປແລ້ວ</div>
          <div className="text-lg font-bold">{formatMoney(summary.totalSpent)}</div>
        </div>
        <div className="border border-black p-3">
          <div className="text-xs">{balanceLabel(summary.balanceType)}</div>
          <div className="text-lg font-bold">{formatMoney(Math.abs(summary.balance))}</div>
        </div>
      </div>

      <h2 className="text-lg font-bold mb-2">ສະຫຼຸບຕາມໝວດໝູ່</h2>
      <table className="w-full border-collapse mb-6 text-sm">
        <thead>
          <tr>
            <th className="border border-black p-2 text-left">ໝວດໝູ່</th>
            <th className="border border-black p-2 text-right">ງົບປະມານ</th>
            <th className="border border-black p-2 text-right">ໃຊ້ໄປ</th>
            <th className="border border-black p-2 text-right">ຄົງເຫຼືອ</th>
          </tr>
        </thead>
        <tbody>
          {summary.categories.map((c) => (
            <tr key={c.id}>
              <td className="border border-black p-2">{c.categoryName}</td>
              <td className="border border-black p-2 text-right">{formatMoney(c.allocatedAmount)}</td>
              <td className="border border-black p-2 text-right">{formatMoney(c.spentAmount)}</td>
              <td className="border border-black p-2 text-right">{formatMoney(c.remaining)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="text-lg font-bold mb-2">ລາຍລະອຽດຄ່າໃຊ້ຈ່າຍ</h2>
      {summary.days.map((day) => (
        <div key={day.dayNumber} className="mb-4 break-inside-avoid">
          <div className="font-bold border-b border-black pb-1 mb-2">
            ມື້ທີ {day.dayNumber} — {format(new Date(day.date), "dd/MM/yyyy")} (ລວມ {formatMoney(day.totalLak)})
          </div>
          {day.expenses.map((exp) => (
            <div key={exp.id} className="flex justify-between gap-4 py-2 border-b border-dashed border-gray-400 break-inside-avoid">
              <div className="flex-1">
                <div className="font-medium">
                  {exp.description}
                  {exp.isNoBill && <span className="ml-2 text-xs">[ບໍ່ມີບິນ]</span>}
                </div>
                <div className="text-xs">
                  {categoryLabel(exp.categoryId, exp.categoryName)} • 
                  {exp.amountPaid} {exp.currency}
                  {exp.currency !== "LAK" ? ` (ອັດຕາ ${exp.exchangeRate})` : ""}
                </div>
                {exp.remark && <div className="text-xs italic">ໝາຍເຫດ: {exp.remark}</div>}
                {exp.attachments?.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-1">
                    {exp.attachments.map((a) =>
                      a.fileType?.toLowerCase().includes("pdf") ? (
                        <div
                          key={a.id}
                          className="h-24 w-40 border border-gray-400 p-2 flex flex-col justify-center text-xs break-all"
                        >
                          <div className="font-semibold">ໃບບິນ PDF</div>
                          <a href={storageUrl(a.fileUrl)} className="underline">
                            {storageUrl(a.fileUrl)}
                          </a>
                        </div>
                      ) : (
                        <img
                          key={a.id}
                          src={storageUrl(a.fileUrl)}
                          alt="receipt"
                          className="h-24 w-auto border border-gray-400 object-contain"
                        />
                      ),
                    )}
                  </div>
                )}
              </div>
              <div className="font-bold whitespace-nowrap">{formatMoney(exp.amountLak)}</div>
            </div>
          ))}
        </div>
      ))}

      <div className="mt-10 grid grid-cols-2 gap-12 text-sm">
        <div className="border-t border-black pt-1 text-center">ລາຍເຊັນຜູ້ເດີນທາງ</div>
        <div className="border-t border-black pt-1 text-center">ລາຍເຊັນຜູ້ອະນຸມັດ</div>
      </div>
    </div>
  );
}
