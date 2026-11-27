const Wallet = require("../../models/user/walletModel");
const WalletTransaction = require("../../models/user/walletTransactionModel");
const { WALLET_PAGE_SIZE } = require("../../config/constants");

const round2 = (n) => Math.round(n * 100) / 100;

const isDuplicateKey = (error) => error && (error.code === 11000 || /E11000/.test(String(error.message)));

const getBalance = async (userId) => {
    const wallet = await Wallet.findOne({ user: userId }).lean();
    return wallet ? wallet.balance : 0;
};

/**
 * Adds money to a wallet. `key` makes the call idempotent: the same refund can never be credited twice,
 * even if two requests race (the unique index on the transaction rejects the second one).
 * Returns { success, duplicate?, balance }.
 */
const creditWallet = async (userId, amount, { reason, description = "", orderId = "", key } = {}) => {
    const value = round2(Number(amount));
    if (!(value > 0)) return { success: false, message: "Invalid amount" };

    let txn;
    try {
        txn = await WalletTransaction.create({
            user: userId,
            type: "CREDIT",
            amount: value,
            reason,
            description,
            orderId,
            idempotencyKey: key || undefined,
        });
    } catch (error) {
        if (isDuplicateKey(error)) return { success: true, duplicate: true, balance: await getBalance(userId) };
        throw error;
    }

    try {
        const wallet = await Wallet.findOneAndUpdate({ user: userId }, { $inc: { balance: value } }, { upsert: true, new: true });
        await WalletTransaction.updateOne({ _id: txn._id }, { $set: { balanceAfter: round2(wallet.balance) } });
        return { success: true, balance: wallet.balance };
    } catch (error) {
        await WalletTransaction.deleteOne({ _id: txn._id }).catch(() => {}); // no ledger line for money that never arrived
        throw error;
    }
};

/**
 * Takes money out of a wallet. The balance check and the deduction are ONE atomic update, so two
 * simultaneous payments can never spend the same money twice.
 */
const debitWallet = async (userId, amount, { reason = "PAYMENT", description = "", orderId = "", key } = {}) => {
    const value = round2(Number(amount));
    if (!(value > 0)) return { success: false, message: "Invalid amount" };

    if (key && (await WalletTransaction.exists({ idempotencyKey: key }))) {
        return { success: true, duplicate: true, balance: await getBalance(userId) };
    }

    const wallet = await Wallet.findOneAndUpdate({ user: userId, balance: { $gte: value } }, { $inc: { balance: -value } }, { new: true });
    if (!wallet) return { success: false, code: "INSUFFICIENT_BALANCE", message: "Your wallet balance is not enough for this order" };

    try {
        await WalletTransaction.create({
            user: userId,
            type: "DEBIT",
            amount: value,
            reason,
            description,
            orderId,
            balanceAfter: round2(wallet.balance),
            idempotencyKey: key || undefined,
        });
    } catch (error) {
        // Could not write the ledger line: give the money back instead of losing track of it.
        await Wallet.updateOne({ user: userId }, { $inc: { balance: value } });
        if (isDuplicateKey(error)) return { success: true, duplicate: true, balance: await getBalance(userId) };
        throw error;
    }
    return { success: true, balance: wallet.balance };
};

const getWalletSummary = async (userId, { page = 1 } = {}) => {
    const balance = await getBalance(userId);
    const total = await WalletTransaction.countDocuments({ user: userId });
    const totalPages = Math.max(1, Math.ceil(total / WALLET_PAGE_SIZE));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const transactions = await WalletTransaction.find({ user: userId })
        .sort({ createdAt: -1, _id: -1 })
        .skip((currentPage - 1) * WALLET_PAGE_SIZE)
        .limit(WALLET_PAGE_SIZE)
        .lean();

    return { balance, transactions, total, totalPages, currentPage };
};

module.exports = { getBalance, creditWallet, debitWallet, getWalletSummary };
