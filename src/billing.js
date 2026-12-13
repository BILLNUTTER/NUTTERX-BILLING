// What each ISP owes NUTTERX for the current month
const { Plan, Payment, Session, Client } = require('./models');

async function statement(isp) {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const plan = isp.plan ? await Plan.findById(isp.plan) : null;
  const [sales, pppoe, payments] = await Promise.all([
    Session.find({ isp: isp._id, source: 'voucher', status: { $ne: 'failed' }, createdAt: { $gte: start } }).select('price').lean(),
    Client.countDocuments({ isp: isp._id, live: true }),
    Payment.find({ isp: isp._id }).sort('-createdAt').limit(50).lean(),
  ]);
  const hotspotSales = sales.reduce((sum, s) => sum + (s.price || 0), 0);
  const round = (n) => Math.round(n * 100) / 100;
  const lines = plan ? [
    { label: 'Monthly fee', amount: plan.monthlyFee },
    { label: `${plan.hotspotPercent}% of hotspot sales (${round(hotspotSales)})`, amount: round((hotspotSales * plan.hotspotPercent) / 100) },
    { label: `${pppoe} active PPPoE clients x ${plan.pppoeFee}`, amount: round(pppoe * plan.pppoeFee) },
  ].filter((l) => l.amount > 0) : [];
  const due = round(lines.reduce((sum, l) => sum + l.amount, 0));
  const paid = round(payments.filter((p) => p.createdAt >= start).reduce((sum, p) => sum + p.amount, 0));
  return {
    month: start.toLocaleDateString('en', { month: 'long', year: 'numeric' }),
    plan: plan && { name: plan.name, description: plan.description }, currency: plan?.currency || isp.currency,
    lines, due, paid, balance: round(due - paid), payments,
  };
}

module.exports = { statement };
