(function (root) {
  'use strict';
  const cents = v => Math.round((Number(v) || 0) * 100);
  const ref = v => String(v ?? '');
  function agreementFor(db, payment) {
    if (!ref(payment?.agreementId).trim()) return null;
    const rows = db.investments.filter(a => a.agreementId === payment.agreementId);
    return rows.length === 1 ? rows[0] : null;
  }
  function statement(db, a, excludeId) {
    let remaining = cents(a.totalPayable), paid = 0;
    const entries = db.repayments.filter(p => p.id !== excludeId && agreementFor(db, p) === a)
      .sort((x,y) => ref(x.date).localeCompare(ref(y.date)) || x.id - y.id)
      .map(payment => {
        const value = cents(payment.amount ?? (Number(payment.principalPaid || 0) + Number(payment.interestPaid || 0)));
        paid += value;
        remaining -= value;
        return {payment, after: Math.max(remaining,0) / 100};
      });
    return {paid: paid / 100, balance: Math.max(remaining,0) / 100, excess: Math.max(-remaining,0) / 100, entries};
  }
  function recalculate(db, today) {
    for (const a of db.investments) {
      const s = statement(db, a);
      a.outstanding = s.balance;
      a.status = a.outstanding === 0 ? 'Repaid' : a.dueDate && a.dueDate < today ? 'Overdue' : 'Outstanding';
    }
  }
  function paymentError(db, p, oldId, dateToday) {
    const a = agreementFor(db, p);
    if (!a) return 'Select a valid, unique investment agreement.';
    const amounts = [p.principalPaid, p.interestPaid];
    if (amounts.some(v => !Number.isFinite(v) || v < 0 || !Number.isSafeInteger(cents(v)) || Math.abs(v - cents(v) / 100) > 1e-8))
      return 'Enter non-negative amounts with no more than two decimal places.';
    if (!String(p.paymentId ?? '').trim()) return 'Enter the payment reference.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '') || p.date > dateToday) return 'Enter the actual payment date, not a future date.';
    if (!['M-Pesa','Bank transfer','Cash'].includes(p.method)) return 'Select the payment method.';
    const total = cents(p.principalPaid) + cents(p.interestPaid);
    if (total <= 0) return 'Enter a repayment greater than zero.';
    const old = db.repayments.find(r => r.id === oldId);
    if (old && old.agreementId !== p.agreementId && agreementFor(db, old)) return 'An existing payment cannot be moved to another agreement.';
    if (total > cents(statement(db, a, oldId).balance) && !(old?.agreementId === p.agreementId && total <= cents(old.amount)))
      return 'This repayment is more than the remaining balance. Refresh and check the agreement.';
    return '';
  }
  root.TechnestusInvestorRepayments = {agreementFor, statement, recalculate, paymentError, cents};
})(typeof window === 'undefined' ? globalThis : window);
