import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/api';
import { Award, Check, X, RefreshCw, AlertTriangle, User, Trophy, Sparkles } from 'lucide-react';

interface Challenge {
  id: string;
  senderId: string;
  receiverId: string;
  matchId: string;
  prediction: 'HOME_WIN' | 'AWAY_WIN' | 'DRAW';
  wagerAmount: number;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'RESOLVED' | 'CANCELLED';
  result: 'SENDER_WON' | 'RECEIVER_WON' | 'DRAW' | null;
  createdAt: string;
  sender: {
    id: string;
    username: string;
  };
  receiver: {
    id: string;
    username: string;
  };
  match: {
    id: string;
    homeTeam: string;
    awayTeam: string;
    status: string;
    outcome: string | null;
  };
}

const ChallengesView: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadChallenges = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await ApiService.getChallenges();
      setChallenges(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load challenges');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChallenges();
  }, []);

  const handleResponse = async (id: string, action: 'ACCEPTED' | 'DECLINED') => {
    try {
      await ApiService.respondChallenge(id, action);
      await loadChallenges();
      await refreshUser();
      alert(`Challenge ${action.toLowerCase()} successfully!`);
    } catch (err: any) {
      alert(err.message || 'Failed to respond to challenge');
    }
  };

  const getStatusBadge = (status: Challenge['status']) => {
    switch (status) {
      case 'ACCEPTED':
        return { label: 'ACCEPTED', color: 'var(--green)', bg: 'var(--green-light)', border: 'rgba(16, 185, 129, 0.3)' };
      case 'DECLINED':
        return { label: 'DECLINED', color: 'var(--red)', bg: 'var(--red-light)', border: 'rgba(239, 68, 68, 0.3)' };
      case 'RESOLVED':
        return { label: 'RESOLVED', color: 'var(--orange)', bg: 'var(--orange-light)', border: 'rgba(245, 158, 11, 0.3)' };
      case 'CANCELLED':
        return { label: 'CANCELLED', color: 'var(--text-muted)', bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.1)' };
      default:
        return { label: 'PENDING', color: 'var(--blue)', bg: 'var(--blue-light)', border: 'rgba(59, 130, 246, 0.3)' };
    }
  };

  const formatPrediction = (pred: string, home: string, away: string) => {
    if (pred === 'HOME_WIN') return `🏠 ${home} Win`;
    if (pred === 'AWAY_WIN') return `✈️ ${away} Win`;
    return '🤝 Draw';
  };

  return (
    <div className="tab-content animate-fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="section-title">Challenge Inbox</h2>
        <button
          onClick={loadChallenges}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            padding: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
          disabled={loading}
          title="Refresh Challenges"
        >
          <RefreshCw size={18} className={loading ? 'spin' : ''} />
        </button>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexGrow: 1, height: '200px' }}>
          <div className="spinner" style={{ width: '30px', height: '30px', borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }}></div>
        </div>
      ) : error ? (
        <div className="alert-box alert-error" style={{ margin: '20px 0' }}>
          <AlertTriangle size={20} />
          <div>{error}</div>
        </div>
      ) : challenges.length === 0 ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '48px 20px',
            textAlign: 'center',
            color: 'var(--text-secondary)',
            gap: '12px',
          }}
        >
          <Award size={48} style={{ opacity: 0.3 }} />
          <div style={{ fontWeight: 600 }}>No challenges yet</div>
          <div style={{ fontSize: '12px' }}>Go to Matches, select an upcoming fixture, and challenge an opponent!</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {challenges.map((c) => {
            const badge = getStatusBadge(c.status);
            const isReceiver = user && c.receiverId === user.id;
            const canRespond = isReceiver && c.status === 'PENDING';
            const predictionText = formatPrediction(c.prediction, c.match.homeTeam, c.match.awayTeam);
            
            // Check if the current user won
            let isWinner = false;
            if (c.status === 'RESOLVED' && c.result) {
              if (c.result === 'SENDER_WON' && !isReceiver) isWinner = true;
              if (c.result === 'RECEIVER_WON' && isReceiver) isWinner = true;
            }
            const isDraw = c.result === 'DRAW';

            return (
              <div
                key={c.id}
                className="card-glass"
                style={{
                  padding: '16px',
                  borderLeft: `4px solid ${badge.color}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                {/* Status Bar */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span
                    className="badge-status"
                    style={{
                      color: badge.color,
                      backgroundColor: badge.bg,
                      border: `1px solid ${badge.border}`,
                    }}
                  >
                    {badge.label}
                  </span>
                  
                  {c.wagerAmount > 0 && (
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 'bold',
                        color: 'var(--primary)',
                        backgroundColor: 'var(--primary-light)',
                        padding: '3px 8px',
                        borderRadius: '20px',
                        border: '1px solid rgba(108, 99, 255, 0.2)',
                      }}
                    >
                      M {c.wagerAmount.toFixed(2)}
                    </span>
                  )}
                </div>

                {/* Match Header */}
                <div style={{ fontSize: '14px', fontWeight: 'bold' }}>
                  {c.match.homeTeam} vs {c.match.awayTeam}
                </div>

                {/* Opponents & Prediction */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <User size={12} />
                    <span>
                      {c.sender.username} → {c.receiver.username} {isReceiver && <b style={{ color: 'var(--primary)' }}>(You)</b>}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sparkles size={12} style={{ color: 'var(--primary)' }} />
                    <span>Prediction: <b>{predictionText}</b></span>
                  </div>
                  
                  {c.status === 'RESOLVED' && c.result && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        color: isDraw ? 'var(--text-primary)' : isWinner ? 'var(--green)' : 'var(--red)',
                        fontWeight: 'bold',
                        marginTop: '4px',
                        backgroundColor: isDraw ? 'rgba(255,255,255,0.03)' : isWinner ? 'var(--green-light)' : 'var(--red-light)',
                        padding: '4px 8px',
                        borderRadius: '6px',
                        alignSelf: 'flex-start',
                      }}
                    >
                      <Trophy size={12} />
                      <span>
                        Result: {c.result.replace('_', ' ')} {isDraw ? '🤝' : isWinner ? '🏆 YOU WON!' : '❌'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Response actions if pending receiver */}
                {canRespond && (
                  <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                    <button
                      onClick={() => handleResponse(c.id, 'ACCEPTED')}
                      className="btn btn-green"
                      style={{ flex: 1, height: '38px', borderRadius: '8px', fontSize: '13px' }}
                    >
                      <Check size={14} />
                      <span>Accept</span>
                    </button>
                    <button
                      onClick={() => handleResponse(c.id, 'DECLINED')}
                      className="btn btn-outline"
                      style={{
                        flex: 1,
                        height: '38px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        color: 'var(--red)',
                        borderColor: 'var(--red)',
                      }}
                    >
                      <X size={14} />
                      <span>Decline</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ChallengesView;
