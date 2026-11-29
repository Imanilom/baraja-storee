const InvoicePeriodCreditLedger = require('./invoice-period-credit.model');

const LEDGER_KEY = 'single-partner';

const validateWeek = (startDate, endDate) => {
  const parseDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const error = new Error('Tanggal periode invoice harus berformat YYYY-MM-DD.');
      error.statusCode = 400;
      throw error;
    }

    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      const error = new Error('Tanggal periode invoice tidak valid.');
      error.statusCode = 400;
      throw error;
    }
    return date;
  };

  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (
    end.getTime() - start.getTime() !== 6 * 86400000 ||
    start.getUTCDay() !== 6 ||
    end.getUTCDay() !== 5
  ) {
    const error = new Error('Periode invoice harus dimulai hari Sabtu dan berakhir hari Jumat.');
    error.statusCode = 400;
    throw error;
  }
};

const getCreditAppliedToEntry = (ledger, creditId) => (
  ledger.applications || []
).reduce((total, application) => (
  total + (application.credits || []).reduce((creditTotal, creditApplication) => (
    creditTotal + (
      creditApplication.credit_id.toString() === creditId.toString()
        ? Number(creditApplication.amount) || 0
        : 0
    )
  ), 0)
), 0);

class InvoicePeriodCreditService {
  async getLedger() {
    try {
      return await InvoicePeriodCreditLedger.findOneAndUpdate(
        { ledger_key: LEDGER_KEY },
        {
          $setOnInsert: {
            balance: 0,
            revision: 0,
            credits: [],
            applications: []
          }
        },
        { new: true, upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      return InvoicePeriodCreditLedger.findOne({ ledger_key: LEDGER_KEY });
    }
  }

  async recordCredit(data, user) {
    const { source_period_start, source_period_end } = data;
    validateWeek(source_period_start, source_period_end);
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      const error = new Error('Nominal kelebihan bayar harus lebih dari 0.');
      error.statusCode = 400;
      throw error;
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const ledger = await this.getLedger();
      const existingCredit = ledger.credits.find((credit) =>
        credit.source_period_start === source_period_start &&
        credit.source_period_end === source_period_end
      );
      if (existingCredit) {
        const error = new Error('Kelebihan bayar untuk periode ini sudah pernah dicatat.');
        error.statusCode = 409;
        throw error;
      }

      const updatedLedger = await InvoicePeriodCreditLedger.findOneAndUpdate(
        {
          ledger_key: LEDGER_KEY,
          revision: ledger.revision,
          credits: {
            $not: {
              $elemMatch: {
                source_period_start,
                source_period_end
              }
            }
          }
        },
        {
          $inc: {
            balance: amount,
            revision: 1
          },
          $push: {
            credits: {
              amount,
              source_period_start,
              source_period_end,
              reference_number: String(data.reference_number || '').trim(),
              notes: String(data.notes || '').trim(),
              recorded_by: user?._id,
              recorded_at: new Date()
            }
          }
        },
        { new: true }
      );
      if (updatedLedger) {
        return updatedLedger.credits.find((credit) =>
          credit.source_period_start === source_period_start &&
          credit.source_period_end === source_period_end
        );
      }
    }

    const error = new Error('Saldo kredit berubah. Muat ulang periode dan coba lagi.');
    error.statusCode = 409;
    throw error;
  }

  async getSourceCredit(startDate, endDate) {
    validateWeek(startDate, endDate);
    const ledger = await InvoicePeriodCreditLedger.findOne({ ledger_key: LEDGER_KEY }).lean();
    if (!ledger) return null;

    const credit = ledger.credits.find((entry) =>
      entry.source_period_start === startDate &&
      entry.source_period_end === endDate
    );
    if (!credit) return null;
    return {
      ...credit,
      remaining_amount: Math.max(
        0,
        (Number(credit.amount) || 0) - getCreditAppliedToEntry(ledger, credit._id)
      )
    };
  }

  async applyCreditsToWeek(startDate, endDate, periodTotal) {
    validateWeek(startDate, endDate);
    const total = Number(periodTotal);
    if (!Number.isFinite(total) || total < 0) {
      throw new Error('Total tagihan periode tidak valid.');
    }

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const ledger = await this.getLedger();
      const existingApplication = ledger.applications.find((application) =>
        application.period_start === startDate &&
        application.period_end === endDate
      );
      if (existingApplication) {
        return {
          applied_amount: Number(existingApplication.amount) || 0,
          remaining_balance: Number(ledger.balance) || 0
        };
      }
      if (total <= 0 || Number(ledger.balance) <= 0) {
        return {
          applied_amount: 0,
          remaining_balance: Number(ledger.balance) || 0
        };
      }

      const appliedByCredit = new Map(
        ledger.credits.map((credit) => [
          credit._id.toString(),
          getCreditAppliedToEntry(ledger, credit._id)
        ])
      );
      const eligibleCredits = ledger.credits
        .filter((credit) => credit.source_period_end < startDate)
        .map((credit) => ({
          credit,
          remaining: Math.max(
            0,
            (Number(credit.amount) || 0) - (appliedByCredit.get(credit._id.toString()) || 0)
          )
        }))
        .filter((entry) => entry.remaining > 0)
        .sort((first, second) =>
          first.credit.source_period_end.localeCompare(second.credit.source_period_end) ||
          first.credit._id.toString().localeCompare(second.credit._id.toString())
        );

      let amountToApply = Math.min(
        total,
        eligibleCredits.reduce((sum, entry) => sum + entry.remaining, 0)
      );
      if (amountToApply <= 0) {
        return {
          applied_amount: 0,
          remaining_balance: Number(ledger.balance) || 0
        };
      }

      let remainingToApply = amountToApply;
      const creditApplications = [];
      for (const entry of eligibleCredits) {
        const amount = Math.min(entry.remaining, remainingToApply);
        if (amount <= 0) break;
        creditApplications.push({
          credit_id: entry.credit._id,
          amount
        });
        remainingToApply -= amount;
      }
      amountToApply -= remainingToApply;

      const updatedLedger = await InvoicePeriodCreditLedger.findOneAndUpdate(
        {
          ledger_key: LEDGER_KEY,
          revision: ledger.revision,
          balance: { $gte: amountToApply },
          applications: {
            $not: {
              $elemMatch: {
                period_start: startDate,
                period_end: endDate
              }
            }
          }
        },
        {
          $inc: {
            balance: -amountToApply,
            revision: 1
          },
          $push: {
            applications: {
              period_start: startDate,
              period_end: endDate,
              amount: amountToApply,
              applied_at: new Date(),
              credits: creditApplications
            }
          }
        },
        { new: true }
      );
      if (updatedLedger) {
        return {
          applied_amount: amountToApply,
          remaining_balance: Number(updatedLedger.balance) || 0
        };
      }
    }

    const error = new Error('Kredit periode sedang diproses. Muat ulang ringkasan invoice.');
    error.statusCode = 409;
    throw error;
  }
}

module.exports = new InvoicePeriodCreditService();
