import { CampRegistration } from "@/types/campRegistration";
import { PaymentReceiptProjection } from "@/utils/campReceipt";
import { formatShortDate } from "@/utils/dateMapper";

interface ReceiptOptions {
  registration: CampRegistration;
  receipt: PaymentReceiptProjection;
  paymentMethod?: string;
  paymentReference?: string;
}

export function campReceiptHtml(opts: ReceiptOptions) {
  const { registration, receipt, paymentMethod, paymentReference } = opts;
  const receiptNo = `RCPT-${(registration.registration_number || "").replace(/\W+/g, "")}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const issuedAt = new Date().toLocaleString();
  const method = (paymentMethod || registration.payment_method || "").replace("_", " ");
  const ref = paymentReference || registration.payment_reference || "";

  const childrenRows = receipt.lines.map(line => `<tr>
    <td>${escapeHtml(line.childName)}</td>
    <td>${escapeHtml(formatShortDate(line.date))}</td>
    <td>${escapeHtml(line.session)}${line.amount < line.charge ? " (part payment)" : ""}</td>
    <td class="num">${line.amount.toFixed(2)}</td>
  </tr>`).join("") + (receipt.advance > 0
    ? `<tr><td colspan="3">Advance payment — not yet allocated to attended services</td><td class="num">${receipt.advance.toFixed(2)}</td></tr>` : "");

  return `<!doctype html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Receipt ${receiptNo}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Inter, Arial, sans-serif; color: #1a1a1a; margin: 0; padding: 24px; overflow-wrap: anywhere; }
  .wrap { max-width: 720px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2f5d3a; padding-bottom: 12px; margin-bottom: 16px; }
  .brand { font-size: 22px; font-weight: 700; color: #2f5d3a; letter-spacing: 0.3px; }
  .brand small { display:block; font-weight:400; font-size:11px; color:#555; letter-spacing:0; }
  .meta { text-align: right; font-size: 12px; color: #333; }
  .meta strong { display:block; font-size: 14px; color:#1a1a1a; }
  h2 { font-size: 16px; margin: 18px 0 8px; color:#2f5d3a; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; font-size: 13px; }
  .grid div span { color:#666; display:inline-block; min-width: 90px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12.5px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e5e5e5; }
  th { background:#f4f7f4; color:#2f5d3a; font-weight:600; }
  tr.muted td { color:#888; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .totals { margin-top: 12px; margin-left: auto; width: 100%; max-width: 320px; font-size: 13px; }
  .totals div { display:flex; justify-content:space-between; padding: 4px 0; }
  .totals .grand { border-top: 2px solid #2f5d3a; padding-top: 6px; margin-top: 4px; font-weight:700; font-size:15px; color:#2f5d3a; }
  .footer { margin-top: 28px; text-align:center; font-size: 11px; color:#666; border-top:1px dashed #ccc; padding-top: 10px; }
  .sign { margin-top: 36px; display:flex; justify-content: space-between; font-size: 12px; }
  .sign div { width: 45%; border-top: 1px solid #999; padding-top: 4px; text-align:center; color:#555; }
  @media print { body { padding: 0; } .noprint { display:none; } }
  @media (max-width: 480px) { body { padding: 12px; } .header { gap: 12px; } .grid { grid-template-columns: 1fr; } th, td { padding: 6px 4px; } }
  .noprint { text-align:right; margin-bottom: 12px; }
  .noprint button { background:#2f5d3a; color:#fff; border:0; padding:8px 14px; border-radius:6px; cursor:pointer; font-size:13px; }
</style></head>
<body>
<div class="wrap">
  <div class="noprint"><button onclick="window.print()">Print Receipt</button></div>
  <div class="header">
    <div class="brand">Amuse Kenya <small>Sigiria Karura Forest Gate F entrance (Sigiria coffee house) / Ngong Road Forest Sanctuary</small></div>
    <div class="meta">
      <strong>RECEIPT</strong>
      <div>#${escapeHtml(receiptNo)}</div>
      <div>Issued: ${escapeHtml(issuedAt)}</div>
    </div>
  </div>

  <div class="grid">
    <div><span>Parent:</span> ${escapeHtml(registration.parent_name || "")}</div>
    <div><span>Reg #:</span> ${escapeHtml(registration.registration_number || "")}</div>
    <div><span>Email:</span> ${escapeHtml(registration.email || "")}</div>
    <div><span>Phone:</span> ${escapeHtml(registration.phone || "")}</div>
    <div><span>Camp:</span> ${escapeHtml((registration.camp_type || "").replace(/-/g, " "))}</div>
    <div><span>Method:</span> ${escapeHtml(method || "—")}</div>
    ${ref ? `<div><span>Reference:</span> ${escapeHtml(ref)}</div>` : ""}
  </div>

  <h2>Payment for</h2>
  <table>
    <thead><tr><th>Child</th><th>Date</th><th>Session / Service</th><th class="num">Paid (KES)</th></tr></thead>
    <tbody>${childrenRows}</tbody>
  </table>

  <div class="totals">
    <div class="grand"><span>${receipt.mode === "full" ? "Total received" : "Amount covered by this receipt"}</span><span>KES ${receipt.total.toFixed(2)}</span></div>
  </div>
  ${receipt.mode === "selected" ? '<p style="font-size:11px;color:#666;margin-top:10px;">This receipt covers selected services from an existing payment. It is not an additional payment.</p>' : ""}

  <div class="sign">
    <div>Received By</div>
    <div>Customer Signature</div>
  </div>

  <div class="footer">
    Thank you for choosing Amuse Kenya. For queries: accounts@amusekenya.co.ke
  </div>
</div>
<script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body></html>`;
}

export function printCampReceipt(opts: ReceiptOptions) {
  if (opts.receipt.total <= 0) return;
  const html = campReceiptHtml(opts);
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) {
    alert("Pop-up blocked. Please allow pop-ups to print the receipt.");
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}

function escapeHtml(s: string): string {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c] as string,
  );
}
