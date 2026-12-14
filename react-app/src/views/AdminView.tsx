import React, { useState } from 'react';
import ApiService from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ShieldAlert, Play, CheckCircle2, AlertCircle, Percent, Undo2, Lock, BadgeCheck } from 'lucide-react';

const AdminView: React.FC = () => {
  const { refreshUser } = useAuth();
  const [resolving, setResolving] = useState<boolean>(false);
  const [result, setResult] = useState<string | null>(null);
  const [isError, setIsError] = useState<boolean>(false);

  const handleResolve = async () => {
    setResolving(true);
    setResult(null);
    setIsError(false);
    try {
      const res = await ApiService.resolveChallenges();
      setResult(res.message || 'Settlement complete');
      await refreshUser();
    } catch (err: any) {
      setResult(`Error: ${err.message || 'Resolution execution failed'}`);
      setIsError(true);
    } finally {
      setResolving(false);
    }
  };

  const policies = [
    { icon: <Percent size={18} />, title: 'Platform Fee', desc: '10% of the pot' },
    { icon: <Undo2 size={18} />, title: 'Draw Policy', desc: 'Sender wins only if their pick is right; a draw pays the receiver unless the sender picked Draw' },
    { icon: <Lock size={18} />, title: 'Wager Locking', desc: 'Funds locked on challenge acceptance' },
    { icon: <BadgeCheck size={18} />, title: 'Settlement', desc: 'Auto-resolved after match finish' },
  ];

  return (
    <div className="tab-content animate-fade-in">
      <h2 className="section-title">Admin Operations</h2>

      {/* Admin Pager Lock / Info box */}
      <div
        className="card-glass"
        style={{
          border: '1px solid rgba(239, 68, 68, 0.25)',
          backgroundColor: 'rgba(239, 68, 68, 0.05)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--red)' }}>
          <ShieldAlert size={20} />
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 'bold' }}>Admin Control Center</h3>
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
          Execute the challenge resolution sweep. This parses finished matches, determines winners based on
          api-football fixtures, awards payouts, refunds cancelled matches, and takes the 10% platform fee.
        </p>
      </div>

      {/* Execution Button */}
      <button
        onClick={handleResolve}
        className="btn btn-primary"
        style={{
          background: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)',
          boxShadow: '0 4px 15px rgba(239, 68, 68, 0.2)',
        }}
        disabled={resolving}
      >
        {resolving ? (
          <div className="spinner"></div>
        ) : (
          <>
            <Play size={16} />
            <span>Resolve Finished Challenges</span>
          </>
        )}
      </button>

      {/* Results Alert */}
      {result && (
        <div className={`alert-box ${isError ? 'alert-error' : 'alert-success'} animate-fade-in`}>
          {isError ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <div>{result}</div>
        </div>
      )}

      {/* Platform Policies */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h3 className="section-title" style={{ fontSize: '15px' }}>Platform Policies</h3>
        {policies.map((p, i) => (
          <div
            key={i}
            className="card-glass"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              padding: '12px 16px',
            }}
          >
            <div style={{ color: 'var(--primary)' }}>{p.icon}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600 }}>{p.title}</span>
              <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{p.desc}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminView;
