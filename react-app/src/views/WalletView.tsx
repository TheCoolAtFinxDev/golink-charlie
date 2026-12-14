import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/api';
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  PlusCircle,
  MinusCircle,
  Lock,
  Trophy,
  Percent,
  RefreshCw,
  AlertTriangle,
  History,
} from 'lucide-react';

interface Transaction {
  id: string;
  userId: string;
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'STAKE_LOCK' | 'WINNING' | 'PLATFORM_FEE' | 'REFUND';
  amount: number;
  status: string;
  description: string | null;
  createdAt: string;
}

const WalletView: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [amount, setAmount] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [transacting, setTransacting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [_, list] = await Promise.all([
        refreshUser(),
        ApiService.getTransactions(),
      ]);
      setTransactions(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load wallet data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleTransaction = async (isDeposit: boolean) => {
    setError(null);
    const val = parseFloat(amount);
    if (isNaN(val) || val <= 0) {
      setError('Please enter a valid positive amount');
      return;
    }

    if (!isDeposit && user && user.winningsBalance < val) {
      setError('Insufficient balance for withdrawal');
      return;
    }

    setTransacting(true);
    try {
      if (isDeposit) {
        await ApiService.deposit(val);
      } else {
        await ApiService.withdraw(val);
      }
      setAmount('');
      // Reload wallet data
      const list = await ApiService.getTransactions();
      setTransactions(list);
      await refreshUser();
      alert(`${isDeposit ? 'Deposit' : 'Withdrawal'} completed successfully!`);
    } catch (err: any) {
      setError(err.message || 'Transaction processing failed');
    } finally {
      setTransacting(false);
    }
  };

  const getTxDetails = (type: Transaction['type']) => {
    const creditTypes = ['DEPOSIT', 'WINNING', 'REFUND'];
    const isCredit = creditTypes.includes(type);
    
    let icon = <PlusCircle size={18} />;
    let color = 'var(--green)';
    let bg = 'var(--green-light)';

    if (type === 'WITHDRAWAL') {
      icon = <MinusCircle size={18} />;
      color = 'var(--orange)';
      bg = 'var(--orange-light)';
    } else if (type === 'STAKE_LOCK') {
      icon = <Lock size={18} />;
      color = 'var(--red)';
      bg = 'var(--red-light)';
    } else if (type === 'PLATFORM_FEE') {
      icon = <Percent size={18} />;
      color = 'var(--red)';
      bg = 'var(--red-light)';
    } else if (type === 'WINNING') {
      icon = <Trophy size={18} />;
      color = 'var(--green)';
      bg = 'var(--green-light)';
    } else if (type === 'REFUND') {
      icon = <RefreshCw size={18} />;
      color = 'var(--blue)';
      bg = 'var(--blue-light)';
    }

    return { icon, color, bg, isCredit };
  };

  const balance = user ? user.winningsBalance.toFixed(2) : '0.00';

  return (
    <div className="tab-content animate-fade-in">
      {/* Wallet Balance Hero */}
      <div className="balance-hero" style={{ boxShadow: 'var(--shadow-lg)' }}>
        <div className="balance-hero-header">
          <Wallet size={18} />
          <span>Available Balance</span>
        </div>
        <div className="balance-hero-amount">M {balance}</div>
        <div className="balance-hero-footer">Lesotho Maloti</div>
      </div>

      {/* Transaction Control Box */}
      <div className="card-glass" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label className="form-label">Amount (M)</label>
          <div className="form-input-with-icon">
            <span className="form-input-icon">M</span>
            <input
              type="number"
              min="0.01"
              step="any"
              className="form-input"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={transacting}
            />
          </div>
        </div>

        {error && (
          <div className="alert-box alert-error animate-fade-in" style={{ padding: '10px 14px' }}>
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <div style={{ fontSize: '12px' }}>{error}</div>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => handleTransaction(true)}
            className="btn btn-green"
            style={{ flex: 1, height: '42px', borderRadius: '10px', fontSize: '13px' }}
            disabled={transacting}
          >
            <ArrowDownLeft size={16} />
            <span>Deposit</span>
          </button>
          <button
            onClick={() => handleTransaction(false)}
            className="btn btn-orange"
            style={{ flex: 1, height: '42px', borderRadius: '10px', fontSize: '13px' }}
            disabled={transacting}
          >
            <ArrowUpRight size={16} />
            <span>Withdraw</span>
          </button>
        </div>
      </div>

      {/* Transaction History Ledger */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <History size={18} style={{ color: 'var(--primary)' }} />
            <h3 className="section-title" style={{ margin: 0, fontSize: '15px' }}>
              Transaction History
            </h3>
          </div>
          <button
            onClick={loadData}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
        </div>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '24px' }}>
            <div className="spinner" style={{ borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }}></div>
          </div>
        ) : transactions.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '24px',
              color: 'var(--text-secondary)',
              fontSize: '12px',
            }}
          >
            No ledger transactions yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {transactions.map((tx) => {
              const details = getTxDetails(tx.type);
              return (
                <div
                  key={tx.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(255,255,255,0.02)',
                    border: `1px solid ${details.bg}`,
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        backgroundColor: details.bg,
                        color: details.color,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {details.icon}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>
                        {tx.type.replace('_', ' ')}
                      </span>
                      {tx.description && (
                        <span style={{ fontSize: '10px', color: 'var(--text-secondary)', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {tx.description}
                        </span>
                      )}
                    </div>
                  </div>

                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: details.color }}>
                    {details.isCredit ? '+' : ''}M {tx.amount.toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default WalletView;
